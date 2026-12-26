import { Fragment, useMemo, useState } from 'react';
import type { NotePath } from '../../../shared/types.ts';
import { dirname, titleOf } from '../../../shared/paths.ts';
import { cx } from '../../lib/cx.ts';
import { attempt, createNote } from '../../store/actions.ts';
import { toast } from '../../store/ui.ts';
import { Button } from '../../ui/index.ts';
import css from './conflict.module.css';
import { sideBySide, type DiffRow } from './merge.ts';
import type { Version } from './saving.ts';
import type { Session } from './session.ts';

/** Lines around a change that stay visible. */
const CONTEXT = 2;

/** Rows to show; a number stands for that many equal lines left out. */
function fold(rows: DiffRow[]): (DiffRow | number)[] {
  const near = rows.map((_, i) => rows.slice(Math.max(0, i - CONTEXT), i + CONTEXT + 1).some((row) => !row.same));
  const shown: (DiffRow | number)[] = [];
  rows.forEach((row, i) => {
    const last = shown.at(-1);
    if (near[i]) shown.push(row);
    else if (typeof last === 'number') shown[shown.length - 1] = last + 1;
    else shown.push(1);
  });
  return shown;
}

/** Both versions next to each other. Nothing is written or thrown away until one of the buttons is pressed. */
export function Conflict({ session, path, mine, theirs }: { session: Session; path: NotePath; mine: string; theirs: Version }) {
  const rows = useMemo(() => fold(sideBySide(mine, theirs.content)), [mine, theirs]);
  const [busy, setBusy] = useState(false);

  const act = async (action: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    await attempt(action);
    setBusy(false);
  };
  const keepBoth = async (): Promise<void> => {
    const copy = await createNote(dirname(path), `${titleOf(path)} (my version)`, mine, { open: false });
    if (!copy) return;
    await session.decide('theirs');
    toast(`Your version is in "${titleOf(copy.path)}", next to this note.`);
  };

  return (
    <section className={css.conflict} aria-label="Two versions of this note">
      <h2>This note changed in two places</h2>
      <p>You edited it here while it also changed on disk, and both touched the same lines. Nothing is lost: choose what to keep.</p>
      <div className={css.choices}>
        <Button busy={busy} onClick={() => act(() => session.decide('mine'))}>
          Keep mine
        </Button>
        <Button busy={busy} onClick={() => act(() => session.decide('theirs'))}>
          Use the other version
        </Button>
        <Button busy={busy} onClick={() => act(keepBoth)}>
          Keep both
        </Button>
      </div>
      <div className={css.table} role="table" aria-label="Differences">
        <div role="row" className={css.head}>
          <span role="columnheader">Mine</span>
          <span role="columnheader">The other version</span>
        </div>
        {rows.map((row, i) =>
          typeof row === 'number' ? (
            <div key={i} role="row" className={css.fold}>
              <span role="cell">
                {row} {row === 1 ? 'line is' : 'lines are'} the same
              </span>
            </div>
          ) : (
            <Fragment key={i}>
              <div role="row" className={cx(css.pair, !row.same && css.changed)}>
                <span role="cell" data-side="Mine" className={cx(row.mine === null && css.none)}>
                  {row.mine}
                </span>
                <span role="cell" data-side="Other" className={cx(row.theirs === null && css.none)}>
                  {row.theirs}
                </span>
              </div>
            </Fragment>
          ),
        )}
      </div>
    </section>
  );
}
