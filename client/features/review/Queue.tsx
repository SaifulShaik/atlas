import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import type { Run } from '../../../shared/types.ts';
import { areaOfPath } from '../../../shared/areas.ts';
import { cx } from '../../lib/cx.ts';
import { useSettings } from '../../store/vault.ts';
import { AreaDot, Button, Row, Rows, TimeAgo } from '../../ui/index.ts';
import { learnedText, runTitle, statusText } from './draft.ts';
import css from './review.module.css';

const PAGE = 40;

function RunRow({ run, runs, chosen }: { run: Run; runs: Run[]; chosen: boolean }) {
  const { areas } = useSettings();
  const path = run.savedPath ?? run.draft?.path ?? run.notePath;
  const detail = run.status === 'running' ? (run.steps.at(-1)?.text ?? 'Starting') : run.learn && ['waiting', 'approved'].includes(run.status) ? learnedText(run.learn) : run.status === 'waiting' ? run.skillName : statusText(run, runs);
  return (
    <Row
      to={{ view: 'review', id: run.id }}
      selected={chosen}
      className={css.run}
      lead={<AreaDot id={path ? areaOfPath(path, areas) : null} />}
      title={runTitle(run)}
      detail={detail}
      side={<TimeAgo time={run.decidedAt ?? run.finishedAt ?? run.createdAt} />}
    />
  );
}

export interface Groups {
  waiting: Run[];
  working: Run[];
  decided: Run[];
}

/** Everything a skill has made or is making, in three groups. */
export function Queue({ groups, runs, chosen, decidedOpen, onDecidedOpen }: { groups: Groups; runs: Run[]; chosen: string | undefined; decidedOpen: boolean; onDecidedOpen: (open: boolean) => void }) {
  const [shown, setShown] = useState(PAGE);
  const rows = (list: Run[], label: string) => (
    <Rows label={label}>
      {list.map((run) => (
        <RunRow key={run.id} run={run} runs={runs} chosen={run.id === chosen} />
      ))}
    </Rows>
  );
  return (
    <>
      <section aria-label="Waiting for you">
        <h2 className={css.group}>
          Waiting for you <span>{groups.waiting.length}</span>
        </h2>
        {groups.waiting.length ? rows(groups.waiting, 'Waiting for you') : <p className={css.quiet}>Nothing right now.</p>}
      </section>
      {groups.working.length > 0 && (
        <section aria-label="Working now">
          <h2 className={css.group}>
            Working now <span>{groups.working.length}</span>
          </h2>
          {rows(groups.working, 'Working now')}
        </section>
      )}
      {groups.decided.length > 0 && (
        <section aria-label="Decided">
          <h2 className={css.group}>
            <button type="button" aria-expanded={decidedOpen} onClick={() => onDecidedOpen(!decidedOpen)}>
              <ChevronRight size={15} strokeWidth={1.75} className={cx(css.turn, decidedOpen && css.turned)} aria-hidden />
              Decided <span>{groups.decided.length}</span>
            </button>
          </h2>
          {decidedOpen && rows(groups.decided.slice(0, shown), 'Decided')}
          {decidedOpen && groups.decided.length > shown && (
            <Button size="small" variant="quiet" className={css.more} onClick={() => setShown(shown + PAGE)}>
              Show more
            </Button>
          )}
        </section>
      )}
    </>
  );
}
