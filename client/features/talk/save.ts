import { sayExpense } from '../../../shared/expenses.ts';
import { isKnown } from '../../../shared/memory.ts';
import { join } from '../../../shared/paths.ts';
import { stepNamed } from '../../../shared/routines.ts';
import { allSteps, whatIsOn } from '../../../shared/schedule.ts';
import { addUnder, LEARNED, SAID } from '../../../shared/talk/day.ts';
import type { Ground, Item } from '../../../shared/talk/items.ts';
import { receiptOf, type Names, type Receipt } from '../../../shared/talk/receipt.ts';
import { sayTime } from '../../../shared/talk/words.ts';
import { appendBlock } from '../../../shared/tidy.ts';
import { minutesOf } from '../../../shared/times.ts';
import type { NotePath } from '../../../shared/types.ts';
import type { Found } from '../../../shared/talk/jobs.ts';
import { calendarApp, hasCalendar } from '../../lib/macApp.ts';
import { api, messageOf } from '../../lib/api.ts';
import { today } from '../../lib/time.ts';
import { addEvent, addRoutineStep, calendarOf, currentRoutine, editStep, tickStep } from '../../store/calendar.ts';
import { addDefect } from '../../store/defects.ts';
import { addExpenses, addFact, homeCurrency, logSets, memoryOf } from '../../store/life.ts';
import { addSubscription } from '../../store/subscriptions.ts';
import { addTasks, editNote, onDailyNote, placeName, trashQuietly, undoAll, type Undo } from '../../store/tidy.ts';
import { applyNotes, isTemplate, useVault } from '../../store/vault.ts';

export interface Saved extends Receipt {
  /** Words that were written down as they are have none. */
  item?: Item;
  path?: NotePath;
  undo: Undo;
  /** It is saved, but something with it did not work. */
  problem?: string;
}

/** What became of one thing: saved, already there, or not possible and why. */
export type Outcome = { saved: Saved; words?: string } | { known: string } | { failed: string };

export const names = (): Names => ({ today: today(), inbox: useVault.getState().settings.folders.inbox, placeName });

/** The one note with this name. Two of them, or a template, are none. */
export function noteNamed(title: string): { path: NotePath; title: string } | null {
  const { notes, settings } = useVault.getState();
  const wanted = title.trim().toLowerCase();
  const found = [...notes.values()].filter((note) => (note.title.toLowerCase() === wanted || note.aliases.some((alias) => alias.toLowerCase() === wanted)) && !isTemplate(note.path, settings));
  return found.length === 1 ? { path: found[0]!.path, title: found[0]!.title } : null;
}

/** The workspace as it is now, to check against what Claude proposes. */
export function groundFor(said: string, before: string): Ground {
  const state = useVault.getState();
  return { today: today(), said, before, settings: state.settings, folders: state.folders, steps: allSteps(calendarOf(state, today())), currency: homeCurrency(), noteNamed: (title) => noteNamed(title)?.path ?? null };
}

type Kept = { path?: NotePath; undo: Undo } | string;

/** A sentence instead of a change says that it is there already. */
async function keep(item: Item): Promise<Kept> {
  const state = useVault.getState();
  const now = today();
  switch (item.do) {
    case 'task': {
      const same = [...state.notes.values()].some(({ path, tasks }) => !isTemplate(path, state.settings) && tasks.some((task) => !task.done && task.text.toLowerCase() === item.text.toLowerCase()));
      return same ? `"${item.text}" is on your list already.` : addTasks([{ text: item.text, due: item.due, high: false }]);
    }
    case 'event': {
      const { title, day: date, start, length, place, people, meeting, repeat } = item;
      const same = whatIsOn(calendarOf(state, now), date).some((thing) => thing.kind === 'event' && thing.title.toLowerCase() === title.toLowerCase() && (start === null || thing.start === start));
      return same ? `"${title}" is in your calendar already.` : addEvent({ title, date, start, length, place, people, meeting, repeat });
    }
    case 'step': {
      const steps = currentRoutine()?.steps ?? [];
      const same = steps.find((step) => step.name.toLowerCase() === item.step.name.toLowerCase());
      if (same && (item.step.start === null || item.step.start === same.start)) return `"${same.name}" is in your routine already.`;
      // A step without a time gets the one that was said. Nothing that is written there is replaced.
      if (same && same.start === null && item.step.days.length === 7) {
        const { name, amount, days } = same;
        return editStep(same, { name, days, amount: amount ?? item.step.amount, start: item.step.start, length: item.step.length });
      }
      return addRoutineStep(item.step, item.kind);
    }
    case 'tick': {
      const done = whatIsOn(calendarOf(state, now), now).some((thing) => thing.kind === 'step' && thing.done && stepNamed([thing.step], item.step.name));
      return done ? `"${item.step.name}" is ticked already.` : tickStep(item.step);
    }
    case 'note': {
      const note = await api.createNote(join(item.spot.folder, `${item.title}.md`), `${item.text}\n`, true);
      applyNotes([note], []);
      return { path: note.path, undo: () => trashQuietly(note.path) };
    }
    case 'add':
      return { path: item.note, undo: await editNote(item.note, (content) => appendBlock(content, item.text)) };
    case 'learned':
      return onDailyNote((path) => editNote(path, (content) => addUnder(content, LEARNED, `- ${item.text}`)));
    case 'remember':
      return isKnown(item.text, memoryOf(state)) ? 'I know that already.' : addFact(item.text);
    case 'folder':
      await api.createFolder(item.spot.folder);
      // With notes in it by now, it stays.
      return { undo: () => api.removeFolder(item.spot.folder).catch(() => {}) };
    case 'defect':
      return addDefect({ title: item.title, area: item.area, severity: item.severity, nextStep: item.next, text: '' });
    case 'spent': {
      const { added, path, undo } = await addExpenses([item.expense]);
      return added.length ? { path, undo } : `${sayExpense(item.expense, now)} is written down already.`;
    }
    case 'sets':
      return logSets(item.logged);
    case 'subscription':
      return addSubscription(item.name, { price: item.price, currency: item.currency, every: item.every, next: item.next });
  }
}

async function saveHere(item: Item): Promise<Outcome> {
  try {
    const kept = await keep(item);
    return typeof kept === 'string' ? { known: kept } : { saved: { ...receiptOf(item, names()), item, path: kept.path, undo: kept.undo } };
  } catch (error) {
    return { failed: `"${receiptOf(item, names()).what}" could not be saved. ${messageOf(error)}` };
  }
}

type Event = Extract<Item, { do: 'event' }>;

/** Puts events into the calendar of the Mac too. One that repeats stays in Atlas, which knows how it repeats. */
async function onMac(outcomes: Outcome[]): Promise<void> {
  const saved = outcomes.flatMap((one) => ('saved' in one && one.saved.item?.do === 'event' && !one.saved.item.repeat ? [one.saved] : []));
  if (!saved.length || !hasCalendar()) return;
  const events = saved.map(({ item }) => item as Event).map(({ title, day, start, length, place }) => ({ title, day, start, minutes: length, place }));
  const { ids, problem } = await calendarApp.add(events).catch((error: unknown) => ({ ids: [], problem: messageOf(error) }));
  const first = saved[0]!;
  if (problem) first.problem = problem;
  if (ids.length) first.undo = undoAll([first.undo, async () => void (await calendarApp.remove(ids))]);
}

/** Many dates at once, one after the other in Atlas and together on the Mac. */
export async function addAll(events: Found[]): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  for (const event of events) outcomes.push(await saveHere({ do: 'event', ...event, people: [], meeting: false, repeat: null }));
  await onMac(outcomes);
  return outcomes;
}

export async function save(item: Item): Promise<Outcome> {
  const outcome = await saveHere(item);
  await onMac([outcome]);
  return outcome;
}

/** Writes a line into the note of today, below a heading. */
export const keepLine = (heading: string, line: string): Promise<{ path: NotePath; undo: Undo }> =>
  onDailyNote((path) => editNote(path, (content) => addUnder(content, heading, `- ${line.replace(/\s+/g, ' ').trim()}`)));

/** The words themselves, in the note of today. Whatever Claude makes of them, they are still there. */
export const keepWords = (said: string): Promise<unknown> => keepLine(SAID, `${sayTime(minutesOf(new Date()))}: ${said}`);

export const undoOf = (saved: Saved[]): Undo => undoAll(saved.map(({ undo }) => undo));
