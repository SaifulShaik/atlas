import type { NoteMeta, NotePath, Settings } from '../../shared/types.ts';
import { addDays, toDay } from '../../shared/dates.ts';
import { readEvents } from '../../shared/events.ts';
import { byCategory, readExpenses, sayMoney, spanNamed, sums, within } from '../../shared/expenses.ts';
import { buildGraph } from '../../shared/links.ts';
import { splitFrontMatter } from '../../shared/parse.ts';
import { memoryForClaude, readMemory } from '../../shared/memory.ts';
import { inFolder } from '../../shared/paths.ts';
import { DAY_NAMES, daysText, EVERY_DAY, weekdayOf } from '../../shared/repeats.ts';
import { isActive, readRoutines, writeStep } from '../../shared/routines.ts';
import { allSteps, tasksByDay, whatIsOn, type CalendarWorld, type Thing } from '../../shared/schedule.ts';
import { readSubscriptions } from '../../shared/subscriptions.ts';
import { sayTime } from '../../shared/talk/words.ts';
import { ticksByDay } from '../../shared/ticks.ts';
import { daysTrained, planOn, readLog, readTraining } from '../../shared/training.ts';
import { makeTidyIndex, type TidyIndex } from '../../shared/tidy.ts';
import type { Core } from '../context.ts';
import type { Notebook } from '../notebook.ts';

/** Enough for a day, and short enough for a quick answer. */
const MOST = { folders: 60, things: 30, week: 20, tasks: 25, notes: 60, excerpts: 3, excerpt: 1500 };

const few = (lines: string[], most: number): string[] => (lines.length > most ? [...lines.slice(0, most), `and ${lines.length - most} more`] : lines);
const block = (title: string, lines: string[], none = 'none'): string => `${title}:\n${lines.length ? lines.map((line) => `- ${line}`).join('\n') : `- ${none}`}`;

function sayThing(thing: Thing): string {
  const time = thing.start === null ? '' : `${sayTime(thing.start)}${thing.end === null ? '' : ` to ${sayTime(thing.end)}`} `;
  if (thing.kind === 'step') return `${time}${thing.title} (routine${thing.done ? ', done' : ''})`;
  if (thing.kind === 'task') return `${thing.title} (task)`;
  if (thing.kind === 'payment') return `${thing.title} (payment)`;
  return `${time}${thing.title} (${thing.event.meeting ? 'meeting' : 'event'}${thing.event.people.length ? ` with ${thing.event.people.join(', ')}` : ''})`;
}

function calendarOf(notes: NoteMeta[], settings: Settings, today: string): CalendarWorld {
  const routines = readRoutines(notes, settings);
  return { events: readEvents(notes, settings), routines, ticks: ticksByDay(notes, routines, settings), tasks: tasksByDay(notes, settings), subs: readSubscriptions(notes, settings), today };
}

/**
 * What is new since Claude was told the last time. Only lines that came or went are sent, because everything that is
 * said in a conversation is read again with every answer. Null when nothing changed.
 */
export function whatChanged(before: string, now: string): string | null {
  const read = (world: string): Map<string, string[]> =>
    new Map(world.split('\n\n').map((text) => {
      const [title = '', ...lines] = text.split('\n');
      return [title, lines];
    }));
  const old = read(before);
  const parts: string[] = [];
  for (const [title, lines] of read(now)) {
    const known = old.get(title);
    if (!known) {
      parts.push([title, ...lines].join('\n'));
      continue;
    }
    const [added, gone] = [lines.filter((line) => !known.includes(line)), known.filter((line) => !lines.includes(line))];
    if (added.length) parts.push(`${title} New:\n${added.join('\n')}`);
    if (gone.length) parts.push(`${title} No longer there:\n${gone.join('\n')}`);
  }
  for (const title of old.keys()) if (!now.split('\n').includes(title)) parts.push(`${title} No longer there.`);
  return parts.length ? parts.join('\n\n') : null;
}

/** What Claude knows about the open workspace, in a few lines. Names and titles only. */
export function describeWorld({ notebook, settings }: Pick<Core, 'notebook' | 'settings'>, now: Date): string {
  const { areas, folders } = settings.value;
  const notes = notebook.list().filter(({ path }) => !inFolder(path, folders.templates));
  const today = toDay(now);
  const world = calendarOf(notes, settings.value, today);
  const running = world.routines.filter((routine) => isActive(routine, today));
  // One that begins later is talked about before that, too.
  const later = running.length ? null : (world.routines.filter(({ starts }) => starts !== null && starts > today).sort((a, b) => a.starts!.localeCompare(b.starts!))[0] ?? null);
  const inRoutine = allSteps({ routines: later ? [later] : running });
  const usable = notebook.folders.filter((folder) => !inFolder(folder, folders.templates) && !inFolder(folder, folders.files) && !inFolder(folder, folders.daily) && !areas.some((area) => area.folder === folder));
  const week = [2, 3, 4, 5, 6].flatMap((ahead) => {
    const day = addDays(today, ahead);
    return whatIsOn(world, day).filter(({ kind }) => kind !== 'step').map((thing) => `${DAY_NAMES[weekdayOf(day)]} ${day}: ${sayThing(thing)}`);
  });
  const open = notes.flatMap(({ tasks }) => tasks).filter((task) => !task.done);
  // The latest ones are the most likely to be talked about.
  const recent = [...notes].sort((a, b) => b.modified - a.modified).filter(({ path }) => !inFolder(path, folders.daily));

  const spent = within(readExpenses(notes, settings.value), spanNamed('this month', today)!);
  const money = sums(spent).flatMap(({ currency, amount }) => [`${sayMoney([{ currency, amount }])} in all`, ...byCategory(spent, currency).map((kind) => `${kind.category}: ${sayMoney([{ currency, amount: kind.amount }])}`)]);
  const plan = readTraining(notes, settings.value).find(({ active }) => active);
  const planned = planOn(plan, today);
  const trained = daysTrained(readLog(notes, settings.value), today);
  const training = plan ? [`${plan.title}. Today: ${planned?.exercises.length ? `${planned.name}, ${planned.exercises.map(({ name }) => name).join(', ')}` : 'rest'}`, `Trained on ${trained} of the last seven days`] : [];

  const memory = memoryForClaude(readMemory(notes, settings.value));

  return [
    ...(memory.length ? [block('What they told you about themselves', memory)] : []),
    block('Areas', areas.map(({ name, purpose }) => (purpose ? `${name}: ${purpose}` : name))),
    block('Other folders', few(usable, MOST.folders)),
    block('Today', few(whatIsOn(world, today).map(sayThing), MOST.things), 'nothing'),
    block('Tomorrow', few(whatIsOn(world, addDays(today, 1)).map(sayThing), MOST.things), 'nothing'),
    block('Later this week', few(week, MOST.week), 'nothing'),
    block(later ? `The routine, which begins on ${later.starts}` : 'The routine', few(inRoutine.map((step) => `${writeStep({ ...step, days: EVERY_DAY })}${step.days.length < 7 ? ` (${daysText(step.days)})` : ''}${step.kind === 'step' ? '' : ` (${step.kind})`}`), MOST.things), 'there is no routine yet'),
    block('Open tasks', few(open.map(({ text, due }) => (due ? `${text} (due ${due})` : text)), MOST.tasks)),
    ...(money.length ? [block('Spent this month, without subscriptions', money)] : []),
    ...(training.length ? [block('Training', training)] : []),
    block('Notes, latest first', few(recent.map(({ title, folder }) => (folder ? `${title} (in ${folder})` : title)), MOST.notes)),
  ].join('\n\n');
}

const indexes = new WeakMap<Notebook, { index: TidyIndex | null }>();

/** Made again only after a note has changed. */
function indexOf({ notebook, settings }: Pick<Core, 'notebook' | 'settings'>): TidyIndex {
  let kept = indexes.get(notebook);
  if (!kept) {
    const fresh = (kept = { index: null });
    indexes.set(notebook, kept);
    notebook.onChange(() => (fresh.index = null));
  }
  return (kept.index ??= makeTidyIndex(notebook.list(), buildGraph(notebook.list()), settings.value));
}

/** The beginnings of the few notes that are about what was just said. */
export function fittingNotes(core: Pick<Core, 'notebook' | 'settings'>, said: string): { path: NotePath; text: string }[] {
  const { notebook, settings } = core;
  const index = indexOf(core);
  const found = [...index.mentioned(said), ...index.similar({ title: '', text: said }, MOST.excerpts).map(({ path }) => path)];
  return [...new Set(found)]
    .filter((path) => !inFolder(path, settings.value.folders.templates))
    .slice(0, MOST.excerpts)
    .flatMap((path) => {
      const text = splitFrontMatter(notebook.peek(path)?.content ?? '').body.trim();
      return text ? { path, text: text.length > MOST.excerpt ? `${text.slice(0, MOST.excerpt)}…` : text } : [];
    });
}
