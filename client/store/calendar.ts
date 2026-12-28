import { create } from 'zustand';
import { toDay } from '../../shared/dates.ts';
import { editAll, eventProps, leaveOut, moveAll, readEvents, type CalendarEvent, type EventPlan, type Move } from '../../shared/events.ts';
import { dirname, join, safeTitle, titleOf } from '../../shared/paths.ts';
import { changeProps, type Change } from '../../shared/records.ts';
import type { Weekday } from '../../shared/repeats.ts';
import { addStep, changeStep, copyDay, isActive, moveStep, readRoutines, removeStep, stepKey, stepNamed, writeStep, type Routine, type Step, type StepKind, type StepText } from '../../shared/routines.ts';
import { allSteps, clashesOf, meetingsOn, nextThing as nextIn, tasksByDay, whatIsOn as thingsOn, type CalendarWorld, type Clash, type Thing } from '../../shared/schedule.ts';
import { setTick, ticksByDay } from '../../shared/ticks.ts';
import type { NoteMeta, NotePath } from '../../shared/types.ts';
import { api, ApiFailure } from '../lib/api.ts';
import { ON_PHONE } from '../lib/phone.ts';
import { shortDay, today } from '../lib/time.ts';
import { subscriptionsOf } from './records.ts';
import { editProps } from './subscriptions.ts';
import { editNote, fileNote, onDailyNote, trashQuietly, undoAll, type Done, type Undo } from './tidy.ts';
import { applyNotes, graphOf, lastOf, useVault } from './vault.ts';

/* ---------- What is there ---------- */

/** Everything the calendar shows, read from the notes once after each change. */
export const calendarOf = lastOf((state, day): CalendarWorld => {
  const { notes, settings } = state;
  const routines = readRoutines(notes.values(), settings);
  return { events: readEvents(notes.values(), settings), routines, ticks: ticksByDay(notes.values(), routines, settings), tasks: tasksByDay(notes.values(), settings), subs: subscriptionsOf(state), today: day };
});

export const useCalendar = (now: string): CalendarWorld => useVault((state) => calendarOf(state, now));

const world = (): CalendarWorld => calendarOf(useVault.getState(), today());

/** Everything on a day, in the order of the clock. */
export const whatIsOn = (day: string): Thing[] => thingsOn(world(), day);

/** The next event or step that has not begun and is not done. */
export const nextThing = (now = new Date()): ReturnType<typeof nextIn> => nextIn(world(), now);

/** The meetings of a day, each with the note that holds what was said: its own, or the one it names. */
export function meetingNotesFor(day: string): { title: string; start: number | null; path: NotePath }[] {
  const { resolve } = graphOf(useVault.getState().notes);
  return meetingsOn(world(), day).map(({ title, start, path, event }) => ({ title, start, path: (event.notes && resolve(event.notes, path)) || path }));
}

/** Steps of a routine that want the same time as an event, in the next four weeks. */
export const clashesIn = (routine: Routine): Clash[] => clashesOf(routine, world().events, today());

/* ---------- Events ---------- */

/** New ones go into a folder next to the notes of each day. They can be moved anywhere later. */
const folderFor = (name: 'Events' | 'Routines'): string => join(useVault.getState().settings.folders.daily, name);

/** A name that is taken gets the day behind it, which the calendar does not show. */
function nameFor(folder: string, title: string, date: string): string {
  const name = safeTitle(title);
  return useVault.getState().notes.has(join(folder, `${name}.md`)) ? `${name} ${date}` : name;
}

const MEETING = '\n## Notes\n\n- \n';

async function createEvent({ title, ...plan }: EventPlan, folder: string, more: Change = {}): Promise<NoteMeta> {
  const content = changeProps(plan.meeting ? MEETING : '\n', { type: 'event', ...eventProps(plan), ...more });
  const note = await api.createNote(join(folder, `${nameFor(folder, title, plan.date)}.md`), content, true);
  applyNotes([note], []);
  return note;
}

const NOTHING: Omit<EventPlan, 'title' | 'date'> = { start: null, length: null, place: null, people: [], meeting: false, repeat: null, until: null };

/** Only a title and a day are needed. */
export async function addEvent(plan: Pick<EventPlan, 'title' | 'date'> & Partial<EventPlan>): Promise<Done> {
  const note = await createEvent({ ...NOTHING, ...plan }, folderFor('Events'));
  return { message: `Added "${plan.title}" on ${shortDay(plan.date)}.`, path: note.path, undo: () => trashQuietly(note.path), made: true };
}

/** For an event that comes again: only the day somebody looks at, or every time. */
export type Scope = 'day' | 'all';

const planOf = ({ title, date, start, length, place, people, meeting, repeat, until }: CalendarEvent): EventPlan => ({ title, date, start, length, place, people, meeting, repeat, until });

/** Takes one day out of an event that comes again, and puts one event there instead. */
async function partWith(event: CalendarEvent, day: string, plan: EventPlan): Promise<Pick<Done, 'path' | 'undo' | 'made'>> {
  const back = await editProps(event.path, leaveOut(event, day));
  try {
    const note = await createEvent({ ...plan, repeat: null, until: null }, dirname(event.path), event.notes ? { notes: `[[${event.notes}]]` } : {});
    return { path: note.path, undo: undoAll([back, () => trashQuietly(note.path)]), made: true };
  } catch (error) {
    await back().catch(() => {});
    throw error;
  }
}

/** Moves an event that was seen on `day`, or makes it longer or shorter. */
export async function moveEvent(event: CalendarEvent, day: string, move: Move, scope: Scope = 'all'): Promise<Done> {
  const message = `"${event.title}" is on ${shortDay(move.day)} now${event.repeat && scope === 'all' ? ', and every time after it moves too' : ''}.`;
  if (event.repeat && scope === 'day') return { message, ...(await partWith(event, day, { ...planOf(event), date: move.day, start: move.start, length: move.length })) };
  return { message, path: event.path, undo: await editProps(event.path, moveAll(event, day, move)) };
}

/** Saves what the form says. A new name renames the note, and links to it follow. */
export async function editEvent(event: CalendarEvent, day: string, plan: EventPlan, scope: Scope = 'all'): Promise<Done> {
  const message = `Saved "${plan.title}".`;
  if (event.repeat && scope === 'day') return { message, ...(await partWith(event, day, plan)) };
  const undo = await editProps(event.path, editAll(event, day, plan));
  if (safeTitle(plan.title) === event.title) return { message, path: event.path, undo };
  const folder = dirname(event.path);
  const moved = await fileNote(event.path, folder, nameFor(folder, plan.title, plan.date));
  return { message, path: moved.path, undo: undoAll([undo, moved.undo]) };
}

export async function removeEvent(event: CalendarEvent, day: string, scope: Scope = 'all'): Promise<Done> {
  if (event.repeat && scope === 'day') return { message: `"${event.title}" does not come on ${shortDay(day)}.`, path: event.path, undo: await editProps(event.path, leaveOut(event, day)) };
  return trashQuietly(event.path);
}

/* ---------- Routines ---------- */

const editRoutine = (path: NotePath, change: (content: string) => string): Promise<Undo> =>
  editNote(path, (content) => {
    try {
      return change(content);
    } catch (error) {
      throw new ApiFailure(0, 'routine', (error as Error).message);
    }
  });

/** Starts today unless another day is given. */
export async function addRoutine(title: string, { starts = today(), steps = [] }: { starts?: string; steps?: StepText[] } = {}): Promise<Done> {
  const text = steps.reduce((content, step) => addStep(content, step), '\n');
  const note = await api.createNote(join(folderFor('Routines'), `${safeTitle(title)}.md`), changeProps(text, { type: 'routine', starts }), true);
  applyNotes([note], []);
  return { message: `Added the routine "${note.title}".`, path: note.path, undo: () => trashQuietly(note.path), made: true };
}

/** The routine that counts now, or else the first one that will. */
export function currentRoutine(): Routine | null {
  const { routines, today: now } = world();
  return routines.find((routine) => isActive(routine, now)) ?? routines.find(({ starts }) => starts !== null && starts > now) ?? null;
}

/** Adds a step to a routine, or to the current one. Without any, a first one begins. */
export async function addRoutineStep(step: StepText, kind: StepKind = 'step', path = currentRoutine()?.path): Promise<Done> {
  if (path) return { message: `Added "${step.name}" to "${titleOf(path)}".`, path, undo: await editRoutine(path, (content) => addStep(content, step, kind)) };
  const made = await addRoutine('My routine');
  try {
    const undo = await editRoutine(made.path!, (content) => addStep(content, step, kind));
    return { ...made, message: `Added "${step.name}" to a new routine.`, undo: undoAll([made.undo, undo]) };
  } catch (error) {
    if (!ON_PHONE) await made.undo().catch(() => {});
    throw error;
  }
}

export async function editStep(step: Step, next: StepText): Promise<Done> {
  return { message: `Saved: ${writeStep(next)}.`, path: step.path, undo: await editRoutine(step.path, (content) => changeStep(content, step, next)) };
}

export async function dropStep(step: Step): Promise<Done> {
  return { message: `Took out "${step.name}".`, path: step.path, undo: await editRoutine(step.path, (content) => removeStep(content, step)) };
}

export async function shiftStep(step: Step, by: -1 | 1): Promise<Done> {
  return { message: `Moved "${step.name}" ${by < 0 ? 'up' : 'down'}.`, path: step.path, undo: await editRoutine(step.path, (content) => moveStep(content, step, by)) };
}

export async function copyRoutineDay({ path }: Routine, from: Weekday, to: Weekday[], says: string): Promise<Done> {
  return { message: `Copied to ${says}.`, path, undo: await editRoutine(path, (content) => copyDay(content, from, to)) };
}

export async function setRoutineDays({ path, title }: Routine, change: { starts?: string | null; ends?: string | null }): Promise<Done> {
  return { message: `Saved "${title}".`, path, undo: await editProps(path, change) };
}

/* ---------- Ticks ---------- */

/** Ticks on their way to the note, by `day` and key of the step, so that a box answers at once. */
const usePending = create<{ pending: ReadonlyMap<string, boolean> }>()(() => ({ pending: new Map() }));

const idOf = (step: Step, day: string): string => `${day}\n${stepKey(step, allSteps(world()))}`;

function setPending(id: string, done: boolean | null): void {
  usePending.setState(({ pending }) => {
    const next = new Map(pending);
    if (done === null) next.delete(id);
    else next.set(id, done);
    return { pending: next };
  });
}

export const usePendingTicks = (): ((step: Step, day: string) => boolean | undefined) => {
  const pending = usePending((state) => state.pending);
  return (step, day) => pending.get(idOf(step, day));
};

let turn: Promise<unknown> = Promise.resolve();

/** Ticks a step in the note of the day, or takes the tick away. `step` can be some words of its name. */
export async function tickStep(step: Step | string, day = toDay(new Date()), done = true): Promise<Done> {
  const steps = allSteps(world());
  const found = typeof step === 'string' ? stepNamed(steps, step) : step;
  if (!found) throw new ApiFailure(0, 'no_step', `There is no single step called "${step as string}".`);
  const id = idOf(found, day);
  setPending(id, done);
  // One after the other, so that quick ticks do not get in each other's way.
  const work = turn.then(() => onDailyNote((path) => editNote(path, (content) => setTick(content, found, steps, done)), day));
  turn = work.catch(() => {});
  try {
    const { path, undo } = await work;
    return { message: done ? `Done: ${found.name}.` : `"${found.name}" is open again.`, path, undo };
  } finally {
    if (usePending.getState().pending.get(id) === done) setPending(id, null);
  }
}
