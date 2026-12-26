import { useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { flushSync } from 'react-dom';
import type { Run } from '../../../shared/types.ts';
import { dirname, join, titleOf, titleProblem } from '../../../shared/paths.ts';
import { isTyping, matchesKeys } from '../../lib/keys.ts';
import { plural } from '../../lib/words.ts';
import { useUi } from '../../store/ui.ts';
import { useVault } from '../../store/vault.ts';
import { Button, Kbd, Problem, Segments, Select, TextArea, TextField } from '../../ui/index.ts';
import { About } from './About.tsx';
import { approve, askForChanges, discard } from './actions.ts';
import { Compare } from './Compare.tsx';
import { newAddresses } from './draft.ts';
import { Reading } from './Reading.tsx';
import css from './review.module.css';

interface Edited {
  title: string;
  folder: string;
  content: string;
}

/** What the founder changed in drafts that still wait, so that looking at another one loses nothing. */
const edited = new Map<string, Edited>();

type Look = 'read' | 'edit' | 'changes';

/** Shown next to a button. Its name stays clean, and aria-keyshortcuts tells screen readers. */
const Key = ({ name }: { name: string }) => (
  <span aria-hidden className={css.key}>
    <Kbd keys={name} />
  </span>
);

/** Single keys work everywhere on the page except in fields and while a window is open. */
function useKeys(keys: Record<string, () => void>): void {
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    const press = (event: KeyboardEvent): void => {
      const { dialog, palette, capture, run } = useUi.getState();
      if (event.defaultPrevented || event.isComposing || dialog || palette || capture || run) return;
      for (const [wanted, act] of Object.entries(latest.current)) {
        if (!matchesKeys(event, wanted) || (isTyping(event.target) && !wanted.startsWith('mod+'))) continue;
        event.preventDefault();
        act();
        return;
      }
    };
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, []);
}

interface DraftProps {
  run: Run;
  heading: Ref<HTMLHeadingElement>;
  /** Why it could not be saved. Kept outside, because the draft itself may change at the same moment. */
  problem: string | null;
  onProblem: (problem: string | null) => void;
  /** How many other drafts wait. */
  others: number;
  onDecided: () => void;
}

/** One draft that waits for a yes or a no. */
export function DraftView({ run, heading, problem, others, onProblem, onDecided }: DraftProps) {
  const draft = run.draft!;
  const { folders, notes } = useVault();
  const edit = run.mode === 'edit';
  // A draft that was fitted to a newer note starts from its new text.
  const key = `${run.id} ${run.mode} ${draft.baseRev}`;
  const [mine, setMine] = useState<Edited>(() => edited.get(key) ?? { title: titleOf(draft.path), folder: dirname(draft.path), content: draft.content });
  const [look, setLook] = useState<Look>(edit ? 'changes' : 'read');
  const [asking, setAsking] = useState(false);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState<'approve' | 'ask' | 'discard' | null>(null);
  const askButton = useRef<HTMLButtonElement>(null);

  const change = (part: Partial<Edited>): void => {
    const next = { ...mine, ...part };
    setMine(next);
    edited.set(key, next);
  };
  const path = join(mine.folder, `${mine.title.trim()}.md`);
  const taken = !edit && notes.has(path);
  const titleError = edit ? null : (titleProblem(mine.title) ?? (taken ? 'There is a note with this name in that folder already.' : null));
  const addresses = useMemo(() => newAddresses(mine.content, draft.before), [mine.content, draft.before]);
  const places = useMemo(() => [...new Set(['', ...folders, mine.folder])].sort((a, b) => a.localeCompare(b)), [folders, mine.folder]);

  const act = async (kind: NonNullable<typeof busy>, action: () => Promise<boolean>): Promise<void> => {
    if (busy) return;
    setBusy(kind);
    const done = await action();
    setBusy(null);
    if (!done) return;
    edited.delete(key);
    if (kind !== 'ask') onDecided();
  };
  const save = (): void => {
    if (titleError) return;
    void act('approve', async () => {
      const wrong = await approve(run, edit ? draft.path : path, mine.content);
      onProblem(wrong);
      return !wrong;
    });
  };
  const drop = (): void => void act('discard', () => discard(run));
  const stopAsking = (): void => {
    flushSync(() => setAsking(false));
    askButton.current?.focus();
  };
  const ask = (): void => {
    if (words.trim()) void act('ask', () => askForChanges(run, words.trim()));
  };
  useKeys({ a: save, 'mod+enter': asking ? ask : save, x: drop, c: () => setAsking(true), ...(edit ? {} : { e: () => setLook(look === 'edit' ? 'read' : 'edit') }) });

  const looks: { value: Look; label: string }[] = edit
    ? [{ value: 'changes', label: 'Changes' }, { value: 'read', label: 'Whole note' }]
    : [{ value: 'read', label: 'Preview' }, { value: 'edit', label: 'Edit' }];

  return (
    <>
      <div className={css.scroll}>
        <div className={css.sheet}>
          <About run={run} title={edit ? titleOf(draft.path) : mine.title.trim() || 'Without a name'} status={edit ? 'Changes to a note you have' : 'A new note'} heading={heading}>
            {draft.summary && <p className={css.summary}>{draft.summary}</p>}
          </About>
          {problem && <Problem>{problem}</Problem>}
          {!!draft.moves?.length && <p className={css.quiet}>{plural(draft.moves.length, 'open task')} of the last plan {draft.moves.length === 1 ? 'goes' : 'go'} on in this one. When you save it, {draft.moves.length === 1 ? 'it is' : 'they are'} marked as moved there.</p>}
          {!edit && (
            <div className={css.place}>
              <TextField label="Name" value={mine.title} maxLength={120} error={titleError} onChange={(event) => change({ title: event.target.value })} />
              <Select label="Folder" value={mine.folder} onChange={(event) => change({ folder: event.target.value })}>
                {places.map((folder) => (
                  <option key={folder} value={folder}>
                    {folder ? folder.replaceAll('/', ' / ') : 'Top of the vault'}
                  </option>
                ))}
              </Select>
            </div>
          )}
          {addresses.length > 0 && (
            <div className={css.addresses}>
              <p>
                Claude cannot open web pages, so check {addresses.length === 1 ? 'this address' : `these ${plural(addresses.length, 'address', 'addresses')}`} yourself:
              </p>
              <ul>
                {addresses.slice(0, 8).map((address) => (
                  <li key={address}>{address}</li>
                ))}
                {addresses.length > 8 && <li>and {addresses.length - 8} more</li>}
              </ul>
            </div>
          )}
          <div className={css.look}>
            <Segments label="How to look at the draft" value={look} options={looks} onChange={setLook} />
            {!edit && <Key name="e" />}
          </div>
          {look === 'changes' ? (
            <Compare before={draft.before ?? ''} after={mine.content} />
          ) : look === 'edit' ? (
            <TextArea label="Text of the note" hideLabel autoFocus className={css.editor} value={mine.content} onChange={(event) => change({ content: event.target.value })} />
          ) : (
            <Reading content={mine.content} />
          )}
        </div>
      </div>
      {asking ? (
        <form
          className={css.ask}
          onSubmit={(event) => {
            event.preventDefault();
            ask();
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            stopAsking();
          }}
        >
          <TextArea label="What should be different?" autoFocus rows={3} maxLength={5000} placeholder="Shorter, and start with the price." value={words} hint="Claude starts again from this draft. This one stays until the new one is ready." onChange={(event) => setWords(event.target.value)} />
          <div>
            <Button onClick={stopAsking}>Cancel</Button>
            <Button variant="primary" type="submit" busy={busy === 'ask'} disabled={!words.trim()}>
              Ask for changes
            </Button>
          </div>
        </form>
      ) : (
        <footer className={css.bar}>
          <Button variant="primary" aria-keyshortcuts="a" busy={busy === 'approve'} disabled={!!titleError} onClick={save}>
            {edit ? 'Apply the changes' : 'Save the note'}
            <Key name="a" />
          </Button>
          <Button ref={askButton} aria-keyshortcuts="c" onClick={() => setAsking(true)}>
            Ask for changes
            <Key name="c" />
          </Button>
          <Button variant="quiet" aria-keyshortcuts="x" busy={busy === 'discard'} onClick={drop}>
            Discard
            <Key name="x" />
          </Button>
          {others > 0 && <span className={css.note}>{others} more after this</span>}
        </footer>
      )}
    </>
  );
}
