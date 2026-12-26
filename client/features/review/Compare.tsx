import { useMemo, useState } from 'react';
import { cx } from '../../lib/cx.ts';
import { plural } from '../../lib/words.ts';
import { Button } from '../../ui/index.ts';
import { compareTexts, type CompareRow, type Piece } from './compare.ts';
import css from './compare.module.css';

const SIGNS = { same: '', added: '+', removed: '−' };
const SPOKEN = { same: '', added: 'Added: ', removed: 'Removed: ' };

function Line({ kind, pieces }: { kind: 'same' | 'added' | 'removed'; pieces: Piece[] }) {
  return (
    <div className={cx(css.line, css[kind])}>
      <span className={css.sign} aria-hidden>
        {SIGNS[kind]}
      </span>
      <span className={css.text}>
        {SPOKEN[kind] && <span className="sr-only">{SPOKEN[kind]}</span>}
        {pieces.map(({ text, changed }, i) => (changed ? <mark key={i}>{text}</mark> : text))}
      </span>
    </div>
  );
}

function Fold({ lines }: { lines: string[] }) {
  const [open, setOpen] = useState(false);
  if (open) return lines.map((text, i) => <Line key={i} kind="same" pieces={[{ text, changed: false }]} />);
  return (
    <div className={css.fold}>
      <Button size="small" variant="quiet" onClick={() => setOpen(true)}>
        Show {lines.length} lines that stay the same
      </Button>
    </div>
  );
}

/** What would change in a note, line by line. */
export function Compare({ before, after }: { before: string; after: string }) {
  const { rows, added, removed } = useMemo(() => compareTexts(before, after), [before, after]);
  if (!added && !removed) return <p className={css.none}>The draft is the same as the note. Nothing would change.</p>;
  return (
    <>
      <p className={css.count}>
        {plural(added, 'line added', 'lines added')}, {plural(removed, 'line removed', 'lines removed')}
      </p>
      <div className={css.compare} role="group" aria-label="Changes in the note">
        {rows.map((row: CompareRow) => (row.kind === 'fold' ? <Fold key={row.key} lines={row.lines} /> : <Line key={row.key} kind={row.kind} pieces={row.pieces} />))}
      </div>
    </>
  );
}
