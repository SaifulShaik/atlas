import { useEffect, useMemo, useState } from 'react';
import type { NoteMeta, NotePath } from '../../../../shared/types.ts';
import { titleOf } from '../../../../shared/paths.ts';
import { api, ApiFailure } from '../../../lib/api.ts';
import { attempt, unsaved } from '../../../store/actions.ts';
import { toast } from '../../../store/ui.ts';
import { applyNotes, graphOf, isTemplate, useNotes, useVault } from '../../../store/vault.ts';
import { Button } from '../../../ui/index.ts';
import { targetFor } from '../editor/choices.ts';
import { readText } from '../texts.ts';
import { Sentence, Source } from './Backlinks.tsx';
import { Fold } from './Fold.tsx';
import { findMentions, linkMention, quoteOf, usefulNames, type Mention } from './mentions.ts';
import css from './panel.module.css';

/** Notes that are looked at, and notes that are shown at first. */
const MOST = 40;
const FEW = 6;

interface Found {
  path: NotePath;
  mentions: Mention[];
}

/** What was found the last time, so going back to a note shows it at once. */
const remembered = new Map<NotePath, NotePath[]>();

/** Notes with one of these names in their text. The server searches; what counts is decided here. */
function useMentions({ path, title, aliases }: NoteMeta): Found[] {
  const notes = useNotes();
  const key = usefulNames([title, ...aliases]).join('\n');
  const names = useMemo(() => (key ? key.split('\n') : []), [key]);
  const [likely, setLikely] = useState<NotePath[]>(() => remembered.get(path) ?? []);
  const [found, setFound] = useState<Found[]>([]);

  useEffect(() => {
    setLikely(remembered.get(path) ?? []);
    if (!names.length) return;
    const stop = new AbortController();
    const search = async (): Promise<void> => {
      const { settings } = useVault.getState();
      const results = await Promise.all(names.slice(0, 6).map((name) => api.search(`"${name.replaceAll('"', '')}"`, stop.signal, MOST)));
      const paths = new Set(results.flatMap(({ hits }) => hits.map((hit) => hit.path)));
      paths.delete(path);
      const next = [...paths].filter((other) => !isTemplate(other, settings)).slice(0, MOST);
      remembered.set(path, next);
      setLikely(next);
    };
    const start = (): void => void search().catch(() => {});
    // People who only pass by do not need the answer.
    const timer = setTimeout(start, 300);
    addEventListener('focus', start);
    return () => {
      clearTimeout(timer);
      removeEventListener('focus', start);
      stop.abort();
    };
  }, [path, names]);

  const versions = likely.map((other) => notes.get(other)?.rev).join();
  useEffect(() => {
    let gone = false;
    void Promise.all(
      likely.map(async (other) => ({ path: other, mentions: useVault.getState().notes.has(other) ? findMentions((await readText(other)) ?? '', names) : [] })),
    ).then((all) => {
      if (!gone) setFound(all.filter(({ mentions }) => mentions.length));
    });
    return () => {
      gone = true;
    };
  }, [likely, versions, names]);

  return found;
}

async function linkIt(from: NotePath, mention: Mention, to: NotePath): Promise<void> {
  // The other note may be open with text that is not saved yet.
  await unsaved.get(from)?.();
  const change = async (): Promise<{ before: string; meta: NoteMeta } | null> => {
    const { content, meta } = await api.readNote(from);
    const next = linkMention(content, mention, targetFor(to, from, graphOf(useVault.getState().notes).resolve));
    return next === null ? null : { before: content, meta: await api.saveNote(from, next, meta.rev) };
  };
  const done = await change().catch((error: unknown) => {
    // Someone else saved in between. The second time starts from their version.
    if (error instanceof ApiFailure && error.code === 'changed') return change();
    throw error;
  });
  if (!done) {
    toast(`That line in "${titleOf(from)}" has changed. Nothing was linked.`);
    return;
  }
  applyNotes([done.meta], []);
  toast(`"${titleOf(from)}" links here now.`, {
    action: { label: 'Undo', run: () => attempt(async () => applyNotes([await api.saveNote(from, done.before, done.meta.rev)], [])) },
  });
}

/** Places that name this note without linking to it. */
export function Mentions({ note }: { note: NoteMeta }) {
  const found = useMentions(note);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!found.length) return null;
  const shown = all ? found : found.slice(0, FEW);
  return (
    <Fold id="mentions" title="Mentioned without a link" count={found.reduce((sum, { mentions }) => sum + mentions.length, 0)}>
      <ul className={css.notes}>
        {shown.map(({ path, mentions }) => (
          <li key={path}>
            <Source path={path} />
            {mentions.map((mention) => (
              <div key={`${mention.line}:${mention.start}`} className={css.mention}>
                <Sentence path={path} line={mention.line} quote={quoteOf(mention.source, mention.start, mention.end)} />
                <Button
                  size="small"
                  variant="quiet"
                  aria-label={`Link it in "${titleOf(path)}", line ${mention.line}`}
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    await attempt(() => linkIt(path, mention, note.path));
                    setBusy(false);
                  }}
                >
                  Link it
                </Button>
              </div>
            ))}
          </li>
        ))}
      </ul>
      {shown.length < found.length && (
        <Button variant="quiet" size="small" className={css.more} onClick={() => setAll(true)}>
          Show {found.length - shown.length} more
        </Button>
      )}
    </Fold>
  );
}
