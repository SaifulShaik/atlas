import { CalendarDays, ChevronRight } from 'lucide-react';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { addDays } from '../../../shared/dates.ts';
import { weekEnd, type AgendaGroup, type AgendaTask } from '../../../shared/tidy.ts';
import type { AreaId } from '../../../shared/types.ts';
import { useRoute } from '../../app/router.ts';
import { cx } from '../../lib/cx.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { longDate } from '../../lib/time.ts';
import { useNextFocus } from '../../lib/useNextFocus.ts';
import { useToday } from '../../lib/useToday.ts';
import { plural } from '../../lib/words.ts';
import { openDaily } from '../../store/actions.ts';
import { useRuns, waitingRuns } from '../../store/runs.ts';
import { useLooseEnds } from '../../store/tidy.ts';
import { inboxNotes, useAreas, useNotes, useVault } from '../../store/vault.ts';
import { A, Button, Empty, Page, Select } from '../../ui/index.ts';
import { AddTask } from './AddTask.tsx';
import { MyDay } from './MyDay.tsx';
import { PaidSoon } from './PaidSoon.tsx';
import { Review } from './Review.tsx';
import { hasReview } from './review.ts';
import { TaskRow } from './TaskRow.tsx';
import css from './today.module.css';
import { isTicked, useAgenda, type TaskActions } from './useAgenda.ts';

const GROUPS: { id: AgendaGroup; title: string; closed?: boolean }[] = [
  { id: 'late', title: 'Late' },
  { id: 'today', title: 'Today' },
  { id: 'week', title: 'This week' },
  { id: 'later', title: 'Later', closed: true },
  { id: 'someday', title: 'No date', closed: true },
];
/** Rows before "Show all". The week stays short, so today keeps the attention. */
const FEW = 40;
const FEW_THIS_WEEK = 10;

export default function TodayRoute() {
  const review = useRoute(({ route }) => route.view === 'today' && route.part === 'review');
  return review ? <Review /> : <TodayView />;
}

function TodayView() {
  const now = useToday();
  const areas = useAreas();
  const [area, setArea] = useState<AreaId | null>(null);
  const { agenda, open, ...actions } = useAgenda(now, area);
  const [current, setCurrent] = useState<string | null>(null);
  const keepFocus = useNextFocus('[data-task]', 'input');
  const { groups, done } = agenda;
  const soon = groups.late.length + groups.today.length + groups.week.length;
  const first = GROUPS.flatMap(({ id, closed }) => (closed ? [] : groups[id]))[0]?.id ?? null;

  /** Arrows move between tasks, Space ticks, D opens the days, Enter opens the note. */
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-task]');
    if (!row || event.metaKey || event.ctrlKey || event.altKey) return;
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-task]')];
    const at = rows.indexOf(row);
    const go = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[event.key];
    if (go !== undefined) rows[Math.min(Math.max(go, 0), rows.length - 1)]?.querySelector('input')?.focus();
    else if (event.key.toLowerCase() === 'd') row.querySelector<HTMLElement>('[data-day]')?.click();
    else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) row.querySelector<HTMLElement>('a')?.click();
    else return;
    event.preventDefault();
  };

  const list = (tasks: AgendaTask[], hideDay = false, few = FEW) => <Tasks {...{ tasks, now, actions, hideDay, few }} current={current ?? first} onCurrent={setCurrent} />;

  return (
    <Page
      title="Today"
      intro={longDate(now)}
      actions={
        <>
          <A to={{ view: 'start' }}>See the whole day</A>
          <Button variant="quiet" icon={CalendarDays} onClick={() => void openDaily(now)}>
            Open today's note
          </Button>
          {open > 0 && (
            <Select label="Area" hideLabel value={area ?? ''} onChange={(event) => setArea(event.target.value || null)}>
              <option value="">All areas</option>
              {areas.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          )}
        </>
      }
    >
      <AddTask now={now} />
      <Also now={now} open={open} />
      <MyDay now={now} />
      <div className={css.lists} onKeyDown={onKeyDown} {...keepFocus}>
        {soon === 0 && <Nothing now={now} open={open} filtered={area !== null} done={done.length} />}
        {GROUPS.map(({ id, title, closed }) => {
          const tasks = groups[id];
          if (!tasks.length) return null;
          const until = id === 'week' ? <span className={css.until}>until {longDate(weekEnd(now))}</span> : null;
          return closed ? (
            <Folded key={id} title={title} count={tasks.length}>
              {list(tasks)}
            </Folded>
          ) : (
            <section key={id} className={css.group} aria-label={title}>
              <h2>
                {title} <span className={css.count}>{tasks.length}</span>
                {until}
              </h2>
              {list(tasks, id === 'today', id === 'week' ? FEW_THIS_WEEK : FEW)}
            </section>
          );
        })}
        {done.length > 0 && (
          <Folded title="Done today" count={done.length} quiet>
            {list(done)}
          </Folded>
        )}
      </div>
      <div className={css.paid}>
        <PaidSoon now={now} />
      </div>
    </Page>
  );
}

interface TasksProps {
  tasks: AgendaTask[];
  now: string;
  actions: TaskActions;
  hideDay: boolean;
  few: number;
  current: string | null;
  onCurrent: (id: string) => void;
}

function Tasks({ tasks, now, actions, hideDay, few, current, onCurrent }: TasksProps) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className={css.tasks}>
        {(all ? tasks : tasks.slice(0, few)).map((task) => (
          <TaskRow
            key={task.id}
            {...{ task, now, hideDay }}
            ticked={isTicked(actions.ticked, task)}
            current={current === task.id}
            onFocus={() => onCurrent(task.id)}
            onTick={(done) => actions.tick(task, done)}
            onDay={(day) => actions.setDay(task, day)}
          />
        ))}
      </ul>
      {tasks.length > few && !all && (
        <Button variant="quiet" size="small" onClick={() => setAll(true)}>
          Show all {tasks.length.toLocaleString('en-GB')}
        </Button>
      )}
    </>
  );
}

function Folded({ title, count, quiet, children }: { title: string; count: number; quiet?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className={cx(css.group, quiet && css.quiet)} aria-label={title}>
      <h2>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          <ChevronRight size={15} strokeWidth={1.75} aria-hidden /> {title} <span className={css.count}>{count.toLocaleString('en-GB')}</span>
        </button>
      </h2>
      {open && children}
    </section>
  );
}

function Nothing({ now, open, filtered, done }: { now: string; open: number; filtered: boolean; done: number }) {
  if (filtered) return <Empty title="Nothing due here">No task in this area has a date in the next seven days.</Empty>;
  if (open || done) {
    return (
      <Empty title="Nothing due this week">
        {done > 0 && !open ? 'You finished everything.' : 'Give a task a day when it should come up here.'}
      </Empty>
    );
  }
  return (
    <Empty title="No tasks yet">
      Write one above, or in any note as <code>- [ ] Call Ana due:{addDays(now, 1)}</code>. Every open task shows up here on its day.
    </Empty>
  );
}

/** What else waits, in one quiet line each. */
function Also({ now, open }: { now: string; open: number }) {
  const inbox = useVault((state) => (ON_PHONE ? 0 : inboxNotes(state).length));
  const drafts = useRuns((state) => waitingRuns(state).length);
  const loose = useLooseEnds(now)?.count ?? 0;
  const notes = useNotes();
  const daily = useVault((state) => state.settings.folders.daily);
  const weekend = [5, 6, 0].includes(new Date(`${now}T12:00`).getDay());
  const waits = inbox + drafts + loose + open > 0;
  const review = waits && (weekend || loose > 10) && !hasReview(notes.keys(), daily, now);
  if (!inbox && !drafts && !review) return null;
  return (
    <aside className={css.also} aria-label="Also waiting">
      {(inbox > 0 || drafts > 0) && (
        <>
          Also waiting: {drafts > 0 && <A to={{ view: 'review' }}>{plural(drafts, 'draft')} to approve</A>}
          {drafts > 0 && inbox > 0 && ' and '}
          {inbox > 0 && <A to={{ view: 'tidy' }}>{plural(inbox, 'note')} in the inbox</A>}.{' '}
        </>
      )}
      {review && (
        <>
          A good moment for the <A to={{ view: 'today', part: 'review' }}>weekly review</A>.
        </>
      )}
    </aside>
  );
}
