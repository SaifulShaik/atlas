import { Check as Tick } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { addDays } from '../../../shared/dates.ts';
import { join } from '../../../shared/paths.ts';
import { api, messageOf } from '../../lib/api.ts';
import { cx } from '../../lib/cx.ts';
import { ON_PHONE, ONLY_ON_COMPUTER } from '../../lib/phone.ts';
import { load, store } from '../../lib/storage.ts';
import { longDate, weekStart } from '../../lib/time.ts';
import { useToday } from '../../lib/useToday.ts';
import { plural } from '../../lib/words.ts';
import { useRuns, waitingRuns } from '../../store/runs.ts';
import { openNote } from '../../store/tabs.ts';
import { useLooseEnds } from '../../store/tidy.ts';
import { applyNotes, inboxNotes, isTemplate, useNotes, useSettings, useVault } from '../../store/vault.ts';
import type { Route } from '../../app/router.ts';
import { A, Button, Page, Problem, TextArea, TextField } from '../../ui/index.ts';
import { plannedWeek, reviewNote, reviewTitle } from './review.ts';
import css from './review.module.css';

const DRAFT = 'review-draft';
const EMPTY = { wishes: ['', '', ''], thoughts: '' };

/** A short guided pass through everything that waits. It ends in a note with three things for next week. */
export function Review() {
  const now = useToday();
  const notes = useNotes();
  const settings = useSettings();
  const inbox = useVault((state) => inboxNotes(state).length);
  const drafts = useRuns((state) => waitingRuns(state).length);
  const loose = useLooseEnds(now)?.count ?? 0;
  const [draft, setDraft] = useState(() => load(DRAFT, EMPTY));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const change = (patch: Partial<typeof EMPTY>): void =>
    setDraft((old) => {
      store(DRAFT, { ...old, ...patch });
      return { ...old, ...patch };
    });

  const { late, done } = useMemo(() => {
    const since = addDays(weekStart(now), now === weekStart(now) ? -7 : 0);
    const tasks = [...notes.values()].filter((note) => !isTemplate(note.path, settings)).flatMap((note) => note.tasks);
    return { late: tasks.filter((task) => !task.done && task.due && task.due < now).length, done: tasks.filter((task) => task.done && task.doneOn && task.doneOn >= since) };
  }, [notes, settings, now]);
  const wishes = draft.wishes.map((text) => text.trim()).filter(Boolean);

  const finish = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      const content = reviewNote({ done: done.map(({ text }) => text), wishes, thoughts: draft.thoughts }, now);
      const note = await api.createNote(join(settings.folders.daily, `${reviewTitle(now)}.md`), content, true);
      store(DRAFT, EMPTY);
      applyNotes([note], []);
      openNote(note.path);
    } catch (error) {
      setProblem(messageOf(error));
      setBusy(false);
    }
  };

  return (
    <Page title="Weekly review" intro="Look at what waits, then choose what matters next. Skip whatever does not help.">
      <ol className={css.steps}>
        <Step title="Empty the inbox" count={inbox} clear="Nothing waits in the inbox." wait={`${plural(inbox, 'note')} to sort`} to={{ view: 'tidy' }} action="Sort them" />
        <Step title="Look at late tasks" count={late} clear="Nothing is late." wait={`${plural(late, 'task')} from earlier days. Do them, move them or let them go`} to={{ view: 'today' }} action="Look at them" />
        <Step title="Check the drafts" count={drafts} clear="No draft waits for you." wait={`${plural(drafts, 'draft')} to approve`} to={{ view: 'review' }} action="Read them" />
        <Step title="Tie up loose ends" count={loose} clear="No loose ends." wait={`${plural(loose, 'loose end')}. Fix the ones that bother you`} to={{ view: 'tidy', part: 'loose-ends' }} action="Look at them" />
        <li className={css.step}>
          <span className={css.mark} aria-hidden />
          <div className={css.wide}>
            <h2>Choose three things for the week of {longDate(plannedWeek(now))}</h2>
            <p>If only these got done, it would be a good week.</p>
            <div className={css.wishes}>
              {draft.wishes.map((text, i) => (
                <TextField key={i} label={`Thing ${i + 1}`} hideLabel placeholder={i === 0 ? 'Such as: send the new price to Harbor Hotels' : undefined} value={text} onChange={(event) => change({ wishes: draft.wishes.map((old, at) => (at === i ? event.target.value : old)) })} />
              ))}
            </div>
            <TextArea label="Anything to remember about this week" rows={3} value={draft.thoughts} onChange={(event) => change({ thoughts: event.target.value })} />
            {problem && <Problem>{problem}</Problem>}
            <div className={css.end}>
              <Button variant="primary" busy={busy} disabled={!wishes.length && !draft.thoughts.trim()} onClick={() => void finish()}>
                Save the review
              </Button>
              <span>{done.length ? `It also lists the ${plural(done.length, 'task')} you finished this week.` : 'It becomes a note next to your daily notes.'}</span>
            </div>
          </div>
        </li>
      </ol>
    </Page>
  );
}

function Step({ title, count, clear, wait, to, action }: { title: string; count: number; clear: ReactNode; wait: ReactNode; to: Route; action: string }) {
  return (
    <li className={cx(css.step, !count && css.clear)}>
      <span className={css.mark} aria-hidden>
        {!count && <Tick size={14} strokeWidth={2} />}
      </span>
      <div>
        <h2>{title}</h2>
        <p>{count ? wait : clear}</p>
      </div>
      {count > 0 && !(ON_PHONE && ONLY_ON_COMPUTER.has(to.view)) && (
        <A to={to} className={css.go}>
          {action}
        </A>
      )}
    </li>
  );
}
