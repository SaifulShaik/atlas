import { create } from 'zustand';
import { isHalt, readReply, type Found, type JobEnd } from '../../../shared/talk/jobs.ts';
import { sayTime } from '../../../shared/talk/words.ts';
import { api, doJob, messageOf } from '../../lib/api.ts';
import { keepPageWhile } from '../../lib/letGo.ts';
import { calendarApp, hasCalendar } from '../../lib/macApp.ts';
import { today } from '../../lib/time.ts';
import { toast, useUi } from '../../store/ui.ts';
import { addAll, type Saved } from './save.ts';
import { keepForLater } from './mute.ts';
import { appNames, launch } from './windows.ts';

/** A job goes on while the person does something else, also when the conversation is closed. There is one at a time. */
export const useJob = create<{ step: string | null }>()(() => ({ step: null }));

export interface Heard {
  tell: (text: string, more?: { saved?: Saved[]; isProblem?: boolean }) => void;
  /** Lets the next answer of Claude know. */
  note: (text: string) => void;
}

let running: AbortController | null = null;
/** Where it is done, and how much thinking it needs. */
export interface How {
  on: 'web' | 'mac';
  hard: boolean;
}

/** A job that waits for an answer. */
let waiting: { said: string; end: JobEnd; how: How } | null = null;

/** The calendar of the Mac as lines of text, for Claude to know. */
export async function macCalendar(days: number): Promise<string> {
  if (!hasCalendar()) return '';
  const { events } = await calendarApp.read(days).catch(() => ({ events: [] }));
  return events.map(({ title, day, start }) => `${day}${start === null ? '' : ` ${sayTime(start)}`} ${title}`).join('\n').slice(0, 8000);
}

export function stopJob(): void {
  running?.abort();
}

/** Words that are for the job and for nobody else. */
export function forJob(said: string, heard: Heard): boolean {
  if (running && isHalt(said)) {
    stopJob();
    heard.tell('Stopped.');
    return true;
  }
  const reply = waiting && readReply(said);
  if (!waiting || !reply) return false;
  const { said: task, end, how } = waiting;
  waiting = null;
  if (reply === 'no') heard.tell("Okay, I'll leave it there.");
  else void startJob(`${task}\n\n(You asked: ${end.question})\n\n${said}`, '', heard, how, `You said: ${end.answer}\nYou asked: ${end.question}\nPage: ${end.page || 'none'}`);
  return true;
}

export async function startJob(said: string, before: string, heard: Heard, how: How, soFar = ''): Promise<void> {
  if (running) return heard.tell("I'm still working on the last thing. Say stop if you don't need it.");
  const stop = (running = new AbortController());
  waiting = null;
  useJob.setState({ step: 'Starting' });
  heard.tell(soFar ? 'Okay, going on.' : "On it. I'll tell you when it's done.");
  /** With the panel closed nobody would see or hear it. */
  const report = (text: string, more: { saved?: Saved[]; isProblem?: boolean } = {}): void => {
    if (useUi.getState().talk) heard.tell(text, more);
    else if (!keepForLater(text) || more.isProblem) toast(text, { kind: more.isProblem ? 'error' : undefined });
    heard.note(`The job "${said.slice(0, 200)}" ended: ${text}`);
  };
  try {
    if (how.on === 'web' && appNames().includes('Google Chrome')) await launch(['Google Chrome']);
    const end = await doJob({ ...how, yes: !!soFar, said, before, soFar, calendar: how.on === 'web' ? await macCalendar(120) : '' }, (step) => useJob.setState({ step }), stop.signal);
    const { saved, words } = await writeDown(end.events);
    if (end.undo) saved.push(changed(end.undo));
    if (end.question) waiting = { said, end, how };
    report([end.answer, words, end.question].filter(Boolean).join(' ') || 'Done.', { saved });
  } catch (error) {
    if (!stop.signal.aborted) report(messageOf(error), { isProblem: true });
  } finally {
    if (running === stop) running = null;
    useJob.setState({ step: null });
  }
}

/** Files on this computer that are different now. */
const changed = (id: string): Saved => ({
  what: 'Changes on your Mac',
  where: 'Files',
  undo: async () => {
    const { failed } = await api.undoJob(id);
    if (failed.length) throw new Error(`These stay as they are: ${failed.join(', ')}.`);
  },
});

async function writeDown(events: Found[]): Promise<{ saved: Saved[]; words: string }> {
  if (!events.length) return { saved: [], words: '' };
  const outcomes = await addAll(events);
  const saved = outcomes.flatMap((one) => ('saved' in one ? [one.saved] : []));
  const problems = [...new Set(outcomes.flatMap((one) => ('failed' in one ? [one.failed] : 'saved' in one && one.saved.problem ? [one.saved.problem] : [])))];
  const old = events.filter(({ day }) => day < today()).length;
  const count = saved.length === 1 ? 'One date is' : `${saved.length} dates are`;
  return { saved, words: [saved.length ? `${count} in your calendar${old ? `, ${old} of them already over` : ''}.` : 'All of that is in your calendar already.', ...problems.slice(0, 2)].join(' ') };
}

keepPageWhile(() => running !== null);
