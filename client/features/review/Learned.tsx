import { ChevronRight, ExternalLink } from 'lucide-react';
import { useState, type Ref } from 'react';
import type { LearnedNote, Learning, Run } from '../../../shared/types.ts';
import { dirname } from '../../../shared/paths.ts';
import { plural } from '../../lib/words.ts';
import { Button, Check, NoteLink, Problem } from '../../ui/index.ts';
import { About } from './About.tsx';
import { discard, saveLearned } from './actions.ts';
import { Key, useKeys } from './keys.tsx';
import css from './learned.module.css';
import { Reading } from './Reading.tsx';
import review from './review.module.css';

/** One page: what Claude makes of it, the whole note on demand, and the way to the original. */
function Summary({ note, chosen, onChoose }: { note: LearnedNote; chosen?: boolean; onChoose?: (chosen: boolean) => void }) {
  // The text is only drawn once it is open. There can be a hundred of them.
  const [open, setOpen] = useState(false);
  return (
    <li className={css.summary}>
      {onChoose && <Check label={`Save "${note.title}"`} checked={chosen} onChange={(event) => onChoose(event.target.checked)} />}
      <div>
        <h2>{note.savedPath ? <NoteLink path={note.savedPath}>{note.title}</NoteLink> : note.title}</h2>
        <p>{note.summary}</p>
        {(note.before !== null || note.cut) && (
          <p className={css.quiet}>
            {note.before !== null && 'Changed since last time. This replaces the summary you have. '}
            {note.cut && 'A very long page, so only its beginning was read.'}
          </p>
        )}
        <details onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary aria-label={`Read the summary of "${note.title}"`}>
            <ChevronRight size={15} strokeWidth={1.75} aria-hidden />
            Read it
          </summary>
          {open && <Reading content={note.content} />}
        </details>
        {/* The open text ends with the same link. */}
        <a hidden={open} href={note.url} target="_blank" rel="noreferrer noopener" aria-label={`Open the original of "${note.title}"`}>
          Original
          <ExternalLink size={14} strokeWidth={1.75} aria-hidden />
        </a>
      </div>
    </li>
  );
}

/** What came of reading a source: how much, what did not work, and every summary. */
export function Learned({ learn, chosen, onChoose }: { learn: Learning; chosen?: ReadonlySet<string>; onChoose?: (id: string, chosen: boolean) => void }) {
  const { read, todo, found, failed, notes, problem } = learn;
  return (
    <>
      {problem && <Problem>{problem}</Problem>}
      {found > 0 && <p className={css.count}>
        {todo ? `Read ${read.toLocaleString('en-GB')} of ${plural(todo, 'page')} that ${todo === 1 ? 'was' : 'were'} new or not looked at for long.` : `Looked at the list of ${plural(found, 'page')}.`}
        {todo > read && ' The next time goes on from here.'}
      </p>}
      {failed.length > 0 && (
        <details className={css.failed}>
          <summary>
            <ChevronRight size={15} strokeWidth={1.75} aria-hidden />
            {plural(failed.length, 'page')} could not be read
          </summary>
          <ul>
            {failed.map((title, i) => (
              <li key={i}>{title}</li>
            ))}
          </ul>
        </details>
      )}
      {notes.length > 0 && (
        <ul className={css.list} aria-label="Summaries">
          {notes.map((note) => (
            <Summary key={note.id} note={note} chosen={chosen?.has(note.id)} onChoose={onChoose && ((yes) => onChoose(note.id, yes))} />
          ))}
        </ul>
      )}
    </>
  );
}

/** Summaries that wait. They go into a folder of their own, so all of them can be saved at once. */
export function LearnedView({ run, heading, others, onDecided }: { run: Run; heading: Ref<HTMLHeadingElement>; others: number; onDecided: () => void }) {
  const { notes } = run.learn!;
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'discard' | null>(null);
  const chosen = new Set(notes.map(({ id }) => id).filter((id) => !left.has(id)));

  const choose = (id: string, yes: boolean): void => {
    const next = new Set(left);
    if (yes) next.delete(id);
    else next.add(id);
    setLeft(next);
  };
  const act = async (kind: 'save' | 'discard', action: () => Promise<boolean>): Promise<void> => {
    if (busy) return;
    setBusy(kind);
    const done = await action();
    setBusy(null);
    if (done) onDecided();
  };
  const save = (): void => {
    if (!chosen.size) return;
    void act('save', async () => {
      const wrong = await saveLearned(run, [...chosen]);
      setProblem(wrong);
      return !wrong;
    });
  };
  const drop = (): void => void act('discard', () => discard(run));
  useKeys({ a: save, 'mod+enter': save, x: drop });

  return (
    <>
      <div className={review.scroll}>
        <div className={review.sheet}>
          <About run={run} title={plural(notes.length, 'summary', 'summaries')} status={`New notes in ${dirname(notes[0]!.path).replaceAll('/', ' / ')}`} heading={heading}>
            <p className={review.summary}>Claude wrote these from your pages. Look for things that are wrong or do not belong here, and take their tick away.</p>
          </About>
          {problem && <Problem>{problem}</Problem>}
          <Learned learn={run.learn!} chosen={chosen} onChoose={choose} />
        </div>
      </div>
      <footer className={review.bar}>
        <Button variant="primary" aria-keyshortcuts="a" busy={busy === 'save'} disabled={!chosen.size} onClick={save}>
          {chosen.size === notes.length ? (notes.length === 1 ? 'Save it' : `Save all ${notes.length}`) : `Save ${chosen.size} of ${notes.length}`}
          <Key name="a" />
        </Button>
        <Button variant="quiet" aria-keyshortcuts="x" busy={busy === 'discard'} onClick={drop}>
          Discard
          <Key name="x" />
        </Button>
        {others > 0 && <span className={review.note}>{others} more after this</span>}
      </footer>
    </>
  );
}
