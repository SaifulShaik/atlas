import { bodyOf, type Body } from '../../shared/body.ts';
import { isSameExpense, readExpenses, sayExpense, writeExpense, type Expense, type ExpenseText } from '../../shared/expenses.ts';
import { MEMORY, readMemory, toYou, type Fact } from '../../shared/memory.ts';
import { readMeals, writeMeals, type DayOfMeals, type Meal } from '../../shared/meals.ts';
import { join, safeTitle } from '../../shared/paths.ts';
import { changeProps, isOfType, type Change } from '../../shared/records.ts';
import type { Coached, Plan } from '../../shared/talk/coach.ts';
import { sayDay } from '../../shared/talk/words.ts';
import { readLog, readTraining, WEIGHT, writeLogged, writeTraining, type Logged, type Training } from '../../shared/training.ts';
import type { NotePath } from '../../shared/types.ts';
import { api, ApiFailure } from '../lib/api.ts';
import { today } from '../lib/time.ts';
import { editProps } from './subscriptions.ts';
import { subscriptionsOf } from './records.ts';
import { editNote, trashQuietly, undoAll, type Done, type Undo } from './tidy.ts';
import { applyNotes, lastOf, useVault } from './vault.ts';

const MONEY = 'Money';
const FITNESS = 'Fitness';

/** Money, training and food, read from the notes once after each change. */
export const expensesOf = lastOf(({ notes, settings }): Expense[] => readExpenses(notes.values(), settings));
export const plansOf = lastOf(({ notes, settings }): Training[] => readTraining(notes.values(), settings));
export const logOf = lastOf(({ notes, settings }) => readLog(notes.values(), settings));
export const mealsOf = lastOf(({ notes, settings }): DayOfMeals[] => readMeals(notes.values(), settings));
export const bodyIn = lastOf(({ notes, settings }) => bodyOf(notes.values(), settings));
export const memoryOf = lastOf(({ notes, settings }): Fact[] => readMemory(notes.values(), settings));
export const useExpenses = (): Expense[] => useVault((state) => expensesOf(state));
export const usePlans = (): Training[] => useVault((state) => plansOf(state));
export const useLog = (): ReturnType<typeof logOf> => useVault((state) => logOf(state));
export const useMeals = (): DayOfMeals[] => useVault((state) => mealsOf(state));
export const useBody = (): ReturnType<typeof bodyIn> => useVault((state) => bodyIn(state));

const ZONES: [RegExp, string][] = [
  [/Toronto|Vancouver|Edmonton|Winnipeg|Halifax|Montreal|Regina|St_Johns|Calgary|Moncton/, 'CAD'],
  [/^Europe\/London/, 'GBP'],
  [/^Europe\/(?:Berlin|Paris|Madrid|Rome|Vienna|Amsterdam|Brussels|Dublin|Lisbon|Helsinki|Athens)/, 'EUR'],
  [/^Australia\//, 'AUD'],
  [/Kolkata|Calcutta/, 'INR'],
];
/** What they paid with last, or else what is used where they live. */
export function homeCurrency(): string {
  const state = useVault.getState();
  const used = expensesOf(state).find(({ currency }) => currency)?.currency ?? subscriptionsOf(state).find(({ currency }) => currency)?.currency;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return used ?? ZONES.find(([place]) => place.test(zone))?.[1] ?? 'USD';
}

/** Adds lines to a note that keeps a list, and makes the note first if it is not there. */
async function addLines(folder: string, title: string, type: string, lines: string[]): Promise<{ path: NotePath; undo: Undo }> {
  const wanted = join(folder, `${title}.md`);
  const there = [...useVault.getState().notes.keys()].find((path) => path.toLowerCase() === wanted.toLowerCase());
  const path = there ?? wanted;
  if (!there) applyNotes([await api.createNote(wanted, `---\ntype: ${type}\n---\n`, false)], []);
  return { path, undo: await editNote(path, (content) => `${content.trimEnd()}\n${/^\s*- [^\n]*$/.test(content.trimEnd().split('\n').at(-1)!) ? '' : '\n'}${lines.map((line) => `- ${line}`).join('\n')}\n`) };
}

/** Writes expenses into the note of their month. What is there already is left out. */
export async function addExpenses(all: ExpenseText[]): Promise<{ added: ExpenseText[]; path?: NotePath; undo: Undo }> {
  const known = expensesOf(useVault.getState());
  const added = all.filter((one, i) => !known.some((other) => isSameExpense(one, other)) && !all.slice(0, i).some((other) => isSameExpense(one, other)));
  const undos: Undo[] = [];
  let path: NotePath | undefined;
  for (const [month, some] of Map.groupBy(added, ({ day }) => day.slice(0, 7))) {
    const done = await addLines(MONEY, `Expenses ${month}`, 'expenses', some.map(writeExpense));
    path = done.path;
    undos.push(done.undo);
  }
  return { added, path, undo: undoAll(undos) };
}

const dropLine = (path: NotePath, line: number, raw: string): Promise<Undo> =>
  editNote(path, (content) => {
    const lines = content.split('\n');
    if (!lines[line - 1]?.includes(raw)) throw new ApiFailure(409, 'changed', 'The note was changed meanwhile. Try again.');
    lines.splice(line - 1, 1);
    return lines.join('\n');
  });
export const removeExpense = async (one: Expense): Promise<Done> => ({ message: `Removed ${sayExpense(one, today())}.`, path: one.path, undo: await dropLine(one.path, one.line, one.raw) });

/** Keeps something for good, until they say "forget that". */
export const addFact = (text: string): Promise<{ path: NotePath; undo: Undo }> => {
  const state = useVault.getState();
  const [there] = [...state.notes.values()].filter((note) => isOfType(note, 'memory', state.settings));
  return addLines(there ? there.folder : state.settings.folders.daily, there?.title ?? MEMORY, 'memory', [text]);
};
export const dropFact = async ({ path, line, text }: Fact): Promise<Done> => ({ message: `Okay, I forgot that ${toYou(text)}.`, path, undo: await dropLine(path, line, text) });

export const logSets = (logged: Logged): Promise<{ path: NotePath; undo: Undo }> => addLines(FITNESS, 'Training log', 'training log', [writeLogged(logged)]);

/** Keeps what is known about the body. A new weight also goes into the log, to see how it changes. */
export async function saveBody(change: Partial<Body>): Promise<{ path: NotePath; undo: Undo }> {
  const known = bodyIn(useVault.getState());
  const fresh = Object.entries(change).filter(([name, value]) => value !== null && value !== undefined && known?.[name as keyof Body] !== value);
  const undos: Undo[] = [];
  let path = known?.path;
  if (!path) {
    const note = await api.createNote(join(FITNESS, 'About me.md'), '---\ntype: body\n---\n\nWhat Atlas needs to plan training and food. Weight is in kilograms, height in centimetres.\n', true);
    applyNotes([note], []);
    path = note.path;
    undos.push(() => trashQuietly(note.path));
  }
  if (fresh.length) undos.push(await editProps(path, Object.fromEntries(fresh) as Change));
  if (change.weight) undos.push((await logSets({ day: today(), name: WEIGHT, unit: 'kg', sets: [{ weight: change.weight, reps: 1 }] })).undo);
  return { path, undo: undoAll(undos) };
}

/** Saves the plans. The first is followed from now on, and the one before it is kept. */
export async function savePlans(plans: Plan[], because: string): Promise<{ path: NotePath; undo: Undo }> {
  const undos: Undo[] = [];
  for (const { path, active } of plansOf(useVault.getState())) if (active) undos.push(await editProps(path, { status: 'other' }));
  let first: NotePath | undefined;
  for (const [i, { title, days }] of plans.entries()) {
    const content = `${changeProps('', { type: 'training', status: i ? 'other' : 'active', since: today() })}\n${because && !i ? `${because}\n\n` : ''}${writeTraining(days)}`;
    const note = await api.createNote(join(FITNESS, `${safeTitle(title)}.md`), content, true);
    applyNotes([note], []);
    first ??= note.path;
    undos.push(() => trashQuietly(note.path));
  }
  return { path: first!, undo: undoAll(undos) };
}

export async function followPlan(plan: Training): Promise<Done> {
  const undos: Undo[] = [];
  for (const { path, active } of plansOf(useVault.getState())) if (active && path !== plan.path) undos.push(await editProps(path, { status: 'other' }));
  undos.push(await editProps(plan.path, { status: 'active' }));
  return { message: `You follow "${plan.title}" now.`, path: plan.path, undo: undoAll(undos) };
}
/** The plan that was made last, apart from the one they follow. */
export const otherPlan = (): Training | null => {
  const state = useVault.getState();
  return plansOf(state).filter(({ active }) => !active).toSorted((a, b) => (state.notes.get(b.path)?.created ?? 0) - (state.notes.get(a.path)?.created ?? 0))[0] ?? null;
};

export async function saveMeals(day: string, meals: Meal[], swaps: string[] = []): Promise<Done> {
  const there = mealsOf(useVault.getState()).find((one) => one.day === day);
  const content = `---\ntype: meals\nday: ${day}\n---\n\n${writeMeals(meals)}${swaps.length ? `\n## If something is not there\n\n${swaps.map((one) => `- ${one}`).join('\n')}\n` : ''}`;
  // A new plan for a day takes the place of the old one, and undo brings that back.
  if (there) return { message: `Changed the meals for ${sayDay(day, today())}.`, path: there.path, undo: await editNote(there.path, () => content) };
  const note = await api.createNote(join(FITNESS, 'Meals', `Meals ${day}.md`), content, true);
  applyNotes([note], []);
  return { message: `Planned the meals for ${sayDay(day, today())}.`, path: note.path, undo: () => trashQuietly(note.path), made: true };
}

export async function copyMeals(from: DayOfMeals, to: string): Promise<Done> {
  const { content } = await api.readNote(from.path);
  const swaps = /\n## If something is not there\n+([\s\S]*?)(?=\n## |$)/.exec(content)?.[1]?.split('\n').filter((line) => line.startsWith('- ')).map((line) => line.slice(2)) ?? [];
  return saveMeals(to, from.meals, swaps);
}

/** Writes down what the coach made. */
export async function saveCoached({ plans, because, meals, facts }: Coached, said: Partial<Body>): Promise<{ what: string; where: string; path?: NotePath; undo: Undo }[]> {
  const saved: { what: string; where: string; path?: NotePath; undo: Undo }[] = [];
  const known = bodyIn(useVault.getState());
  const news = Object.fromEntries(Object.entries({ ...said, ...facts }).filter(([name, value]) => value && known?.[name as keyof Body] !== value)) as Partial<Body>;
  if (Object.keys(news).length) saved.push({ what: 'What you said about yourself', where: 'About me', ...(await saveBody(news)) });
  if (plans.length) saved.push({ what: plans.map(({ title }) => title).join(', '), where: 'Training', ...(await savePlans(plans, because)) });
  if (meals) saved.push({ what: `Meals for ${sayDay(meals.day, today())}`, where: 'Food', ...(await saveMeals(meals.day, meals.meals, meals.swaps)) });
  return saved;
}
