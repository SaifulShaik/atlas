import { create } from 'zustand';
import { readBody } from '../../../shared/body.ts';
import { afterCycles, cyclesUntil } from '../../../shared/cycles.ts';
import { categoryOf, sayMoney, sums } from '../../../shared/expenses.ts';
import { money } from '../../../shared/money.ts';
import type { MailAccount } from '../../../shared/types.ts';
import { isHalt, readReply, type Found, type JobEnd, type Payment } from '../../../shared/talk/jobs.ts';
import { reportNote } from '../../../shared/talk/research.ts';
import { sayTime } from '../../../shared/talk/words.ts';
import { api, doJob, messageOf } from '../../lib/api.ts';
import { keepPageWhile } from '../../lib/letGo.ts';
import { calendarApp, hasCalendar } from '../../lib/macApp.ts';
import { today } from '../../lib/time.ts';
import { plural } from '../../lib/words.ts';
import { addExpenses, saveCoached } from '../../store/life.ts';
import { subscriptionsOf } from '../../store/records.ts';
import { addSubscription } from '../../store/subscriptions.ts';
import { useVault } from '../../store/vault.ts';
import { toast, useUi } from '../../store/ui.ts';
import { addAll, save, type Saved } from './save.ts';
import { keepForLater } from './mute.ts';
import { appNames, findApps, launch } from './windows.ts';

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
  on: 'web' | 'mac' | 'mail' | 'coach' | 'research';
  hard: boolean;
  /** The mail account to look into. */
  account?: MailAccount;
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
  // The coach asks for facts, and a mailbox is chosen by its name.
  const isFact = waiting && ((waiting.how.on === 'coach' && Object.keys(readBody(said)).length > 0) || (waiting.how.on === 'mail' && !waiting.how.account && accountNamed(said) !== null));
  const reply = isFact ? 'yes' : waiting && readReply(said);
  if (!waiting || !reply) return false;
  const { said: task, end, how } = waiting;
  waiting = null;
  if (reply !== 'no' && (how.on === 'coach' || (how.on === 'mail' && !how.account))) void startJob(how.on === 'mail' ? `${task} (${said})` : said, how.on === 'mail' ? '' : task, heard, how);
  else if (reply === 'no') heard.tell("Okay, I'll leave it there.");
  else void startJob(`${task}\n\n(You asked: ${end.question})\n\n${said}`, '', heard, how, `You said: ${end.answer}\nYou asked: ${end.question}\nPage: ${end.page || 'none'}`);
  return true;
}

export async function startJob(said: string, before: string, heard: Heard, how: How, soFar = ''): Promise<void> {
  if (running) return heard.tell("I'm still working on the last thing. Say stop if you don't need it.");
  if (how.on === 'mail' && !how.account) {
    const accounts = useVault.getState().settings.talk.accounts;
    const account = accounts.length > 1 ? accountNamed(`${said} ${before}`) : (accounts[0] ?? null);
    if (accounts.length && !account) {
      const question = `Which mailbox: ${accounts.map(({ name }) => name).join(' or ')}?`;
      waiting = { said, end: { answer: '', question, page: '', events: [], payments: [] }, how };
      return heard.tell(question);
    }
    if (!account) return heard.tell('Tell me first which mailboxes you have. Add them in Settings, Talk, under Your email, and then ask me again.');
    how = { ...how, account };
  }
  const stop = (running = new AbortController());
  waiting = null;
  useJob.setState({ step: 'Starting' });
  heard.tell(soFar ? 'Okay, going on.' : how.on === 'coach' ? 'Give me a moment.' : how.on === 'research' ? "I'll look into it. This takes a few minutes." : how.account ? `I'll look into your ${how.account.name} email.` : "On it. I'll tell you when it's done.");
  /** With the panel closed nobody would see or hear it. */
  const report = (text: string, more: { saved?: Saved[]; isProblem?: boolean } = {}): void => {
    if (useUi.getState().talk) heard.tell(text, more);
    else if (!keepForLater(text) || more.isProblem) toast(text, { kind: more.isProblem ? 'error' : undefined });
    heard.note(`The job "${said.slice(0, 200)}" ended: ${text}`);
  };
  try {
    if ((how.on === 'web' || how.on === 'mail') && appNames().includes('Google Chrome')) await launch(['Google Chrome']);
    const end = await doJob({ ...how, yes: !!soFar, said, before, soFar, calendar: how.on === 'web' ? await macCalendar(120) : '' }, (step) => useJob.setState({ step }), stop.signal);
    const { saved, words } = await writeDown(end.events);
    const paid = await writeMoney(end.payments);
    saved.push(...paid.saved);
    if (end.coached) saved.push(...(await saveCoached(end.coached, { ...readBody(before), ...readBody(said) })));
    if (end.report) saved.push(...(await keepReport(end.report)));
    if (end.undo) saved.push(changed(end.undo));
    if (end.question) waiting = { said, end, how };
    report([end.answer, words, paid.words, end.question].filter(Boolean).join(' ') || 'Done.', { saved });
  } catch (error) {
    if (!stop.signal.aborted) report(messageOf(error), { isProblem: true });
  } finally {
    if (running === stop) running = null;
    useJob.setState({ step: null });
  }
}

/** A note with everything that was found, next to the others of its kind. */
async function keepReport(report: NonNullable<JobEnd['report']>): Promise<Saved[]> {
  const outcome = await save({ do: 'note', title: report.title, text: reportNote(report, report.day), spot: { folder: 'Research', isNew: false } });
  if ('failed' in outcome) throw new Error(outcome.failed);
  return 'saved' in outcome ? [outcome.saved] : [];
}

/** Where something is looked up when nobody is there to choose. */
function placeFor(said: string): How | string {
  if (/\b(?:e-?mails?|mails?|inbox|mailbox)\b/i.test(said)) {
    const accounts = useVault.getState().settings.talk.accounts;
    const account = accounts.length > 1 ? accountNamed(said) : accounts[0];
    if (account) return { on: 'mail', hard: true, account };
    return accounts.length ? `Say which mailbox: ${accounts.map(({ name }) => name).join(' or ')}.` : 'Tell me first which mailboxes you have. Add them in Settings, Talk, under Your email.';
  }
  // What they wrote themselves is on this computer too.
  if (/\b(?:files?|folders?|downloads|desktop|documents?|notes?)\b|\bmy (?:\w+ )?(?:day|week|month|tasks?|calendar|schedule|journal|routine|training|workouts?|spending|expenses|goals?|projects?)\b/i.test(said)) return { on: 'mac', hard: false };
  // A site where they are signed in, or the open web.
  return { on: /\bmy\b|\b[\w-]+\.(?:com|ca|org|net|edu|io)\b/i.test(said) ? 'web' : 'research', hard: false };
}

/** Why words cannot be done without anybody there, or null. */
export const aloneProblem = (said: string): string | null => {
  const place = placeFor(said);
  return typeof place === 'string' ? place : null;
};

/** Looks something up while nobody is there, and gives what there is to say. It saves and changes nothing. */
export async function doAlone(said: string, last: string): Promise<string> {
  const how = placeFor(said);
  if (typeof how === 'string') return how;
  if (running) throw new Error('Another job was running.');
  const stop = (running = new AbortController());
  useJob.setState({ step: 'Starting' });
  try {
    if (how.on === 'web' || how.on === 'mail') {
      await findApps();
      if (appNames().includes('Google Chrome')) await launch(['Google Chrome']);
    }
    const end = await doJob({ ...how, alone: true, yes: false, said, before: '', soFar: last, calendar: '' }, (step) => useJob.setState({ step }), stop.signal);
    return [end.answer, end.question].filter(Boolean).join(' ');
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

/** The mailbox that somebody names, by its own name or its address. */
function accountNamed(said: string): MailAccount | null {
  const words = ` ${said.toLowerCase().replace(/[^\p{L}\p{N}@.]+/gu, ' ')} `;
  const found = useVault.getState().settings.talk.accounts.filter(({ name, address }) => words.includes(` ${name.toLowerCase()} `) || words.includes(address.toLowerCase()));
  return found.length === 1 ? found[0]! : null;
}

/** Puts what was paid once with the expenses, and what is paid again and again with the subscriptions. */
async function writeMoney(payments: Payment[]): Promise<{ saved: Saved[]; words: string }> {
  if (!payments.length) return { saved: [], words: '' };
  const saved: Saved[] = [];
  const now = today();
  const { added, path, undo } = await addExpenses(payments.filter(({ every, day }) => !every && day <= now).map(({ what, day, amount, currency }) => ({ what, day, amount, currency, category: categoryOf(what) })));
  if (added.length) saved.push({ where: 'Money', what: plural(added.length, 'expense'), path, undo });
  const known = subscriptionsOf(useVault.getState());
  const fresh = new Map<string, Payment>();
  // The latest receipt says what it costs now.
  for (const one of payments.filter(({ every }) => every).toSorted((a, b) => a.day.localeCompare(b.day))) if (!known.some(({ title }) => title.toLowerCase() === one.what.toLowerCase())) fresh.set(one.what.toLowerCase(), one);
  for (const { what, amount, currency, every, day } of fresh.values()) {
    const next = day >= now ? day : afterCycles(day, every!, Math.max(1, cyclesUntil(day, every!, now)));
    const done = await addSubscription(what, { price: amount, currency, every, next, category: categoryOf(what) === 'Other' ? null : categoryOf(what) });
    saved.push({ where: 'Subscription', what: `${what}, ${money(amount, currency)} a ${every}`, path: done.path, undo: done.undo });
  }
  const parts = [added.length ? `${plural(added.length, 'expense')}, ${sayMoney(sums(added))} together` : '', fresh.size ? plural(fresh.size, 'subscription') : ''].filter(Boolean);
  return { saved, words: parts.length ? `I wrote down ${parts.join(' and ')}.` : 'All of these payments were written down already.' };
}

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
