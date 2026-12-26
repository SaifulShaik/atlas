import { useState } from 'react';
import type { NotePath } from '../../../../shared/types.ts';
import { dirname } from '../../../../shared/paths.ts';
import { useGraph, useNotes } from '../../../store/vault.ts';
import { AreaDot, Button, NoteLink } from '../../../ui/index.ts';
import { useTexts } from '../texts.ts';
import { Fold } from './Fold.tsx';
import { linkQuote, type Quote } from './mentions.ts';
import css from './panel.module.css';

/** Notes shown at first. */
const FEW = 12;

/** Notes that link to this one, with the sentence around each link. */
export function Backlinks({ path }: { path: NotePath }) {
  const notes = useNotes();
  const { back, resolve } = useGraph();
  const [all, setAll] = useState(false);

  const lines = new Map<NotePath, Set<number>>();
  for (const { from, line } of back.get(path) ?? []) lines.set(from, (lines.get(from) ?? new Set()).add(line));
  const from = [...lines.keys()].sort((a, b) => notes.get(b)!.modified - notes.get(a)!.modified);
  const shown = all ? from : from.slice(0, FEW);
  const textOf = useTexts(shown);

  return (
    <Fold id="links" title="Linked from" count={from.length || undefined}>
      {from.length ? (
        <ul className={css.notes}>
          {shown.map((other) => {
            const text = textOf(other)?.split('\n');
            return (
              <li key={other}>
                <Source path={other} />
                {[...lines.get(other)!].map((line) => {
                  const quote = text && linkQuote(text[line - 1] ?? '', (link) => resolve(link.target, other) === path);
                  return quote && <Sentence key={line} path={other} line={line} quote={quote} />;
                })}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={css.none}>No other note links here yet.</p>
      )}
      {shown.length < from.length && (
        <Button variant="quiet" size="small" className={css.more} onClick={() => setAll(true)}>
          Show {from.length - shown.length} more
        </Button>
      )}
    </Fold>
  );
}

/** The note a sentence comes from. */
export function Source({ path }: { path: NotePath }) {
  const note = useNotes().get(path);
  return (
    <NoteLink path={path} className={css.source} title={dirname(path) || undefined}>
      <AreaDot id={note?.area ?? null} />
      <span className="truncate">{note?.title}</span>
    </NoteLink>
  );
}

/** One sentence. It leads to its line. */
export function Sentence({ path, line, quote: { text, range } }: { path: NotePath; line: number; quote: Quote }) {
  return (
    <NoteLink path={path} line={line} className={css.sentence}>
      {text.slice(0, range[0])}
      <b>{text.slice(...range)}</b>
      {text.slice(range[1])}
    </NoteLink>
  );
}
