import type { NoteMeta, NotePath, Settings } from './types.ts';
import { addDays, isDay } from './dates.ts';
import { isOfType, textOf } from './records.ts';
import { weekdayOf, type Weekday } from './repeats.ts';

export const FULL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export interface Exercise {
  name: string;
  sets: number;
  /** "6-8", "12", "30 s" or "AMRAP". */
  reps: string;
  /** Seconds between sets. */
  rest: number | null;
  note: string | null;
}
export interface TrainingDay {
  day: Weekday;
  /** "Push", or "Rest". */
  name: string;
  exercises: Exercise[];
}
/** A week of training. One note each, `type: training`. The one with `status: active` is followed. */
export interface Training {
  path: NotePath;
  title: string;
  active: boolean;
  days: TrainingDay[];
}

const plain = (text: string): string => text.replace(/[|\n[\]<>#]+/g, ' ').replace(/\s+/g, ' ').trim();
const WEEK: Weekday[] = [1, 2, 3, 4, 5, 6, 0];
/** From a name such as "monday" or "Mon". */
export const weekdayNamed = (text: string): Weekday | null => {
  const word = text.trim().toLowerCase();
  const found = word.length < 3 ? -1 : FULL_DAYS.findIndex((name) => name.toLowerCase().startsWith(word));
  return found < 0 ? null : found;
};

export const writeExercise = ({ name, sets, reps, rest, note }: Exercise): string => `${plain(name)}: ${sets} x ${plain(reps)}${rest ? `, ${rest} s rest` : ''}${note ? ` (${plain(note).replace(/[()]/g, '')})` : ''}`;
export function readExercise(text: string): Exercise | null {
  const [match, name = '', sets, reps = '', rest, note] = /^(.+?):\s*(\d{1,2})\s*[x×]\s*([^,(]+?)(?:,\s*(\d{1,3})\s*s(?:ec(?:onds)?)?\s*rest)?\s*(?:\((.+)\))?$/i.exec(text.trim()) ?? [];
  return match ? { name: name.trim(), sets: Number(sets), reps: reps.trim(), rest: rest ? Number(rest) : null, note: note ?? null } : null;
}
export const writeTraining = (days: TrainingDay[]): string => days.map(({ day, name, exercises }) => `## ${FULL_DAYS[day]}: ${plain(name)}\n\n${exercises.length ? `${exercises.map((one) => `- ${writeExercise(one)}`).join('\n')}\n` : ''}`).join('\n');

export function readTraining(notes: Iterable<NoteMeta>, settings: Pick<Settings, 'folders'>): Training[] {
  return [...notes]
    .filter((note) => isOfType(note, 'training', settings))
    .map(({ path, title, props, headings, entries = [] }) => {
      const days = headings.flatMap(({ text }) => {
        const [, first = '', name = ''] = /^(\p{L}+)\s*[:–-]?\s*(.*)$/u.exec(text) ?? [];
        const day = weekdayNamed(first);
        return day === null ? [] : [{ day, name: name || 'Training', exercises: entries.filter(({ part }) => part === text).flatMap((entry) => readExercise(entry.text) ?? []) }];
      });
      return { path, title, active: textOf(props, 'status')?.toLowerCase() === 'active', days };
    })
    .sort((a, b) => Number(b.active) - Number(a.active) || a.title.localeCompare(b.title));
}
export const planOn = (plan: Training | undefined, day: string): TrainingDay | null => plan?.days.find((one) => one.day === weekdayOf(day)) ?? null;

/* ---------- What was done ---------- */

export interface OneSet {
  /** Null for the own weight. */
  weight: number | null;
  reps: number;
}
export interface Logged {
  day: string;
  name: string;
  unit: 'kg' | 'lb';
  sets: OneSet[];
}
/** The line of somebody's own weight. */
export const WEIGHT = 'Body weight';

export const writeLogged = ({ day, name, unit, sets }: Logged): string => `${day} | ${plain(name)} | ${sets.map(({ weight, reps }) => (weight === null ? `${reps} reps` : name === WEIGHT ? `${weight} ${unit}` : `${weight} ${unit} x ${reps}`)).join(', ')}`;
export function readLogged(text: string): Logged | null {
  const [day = '', name = '', done = ''] = text.split('|').map((part) => part.trim());
  if (!isDay(day) || !name) return null;
  const sets = done.split(',').flatMap((part): OneSet[] => {
    const [, weight, , reps] = /^(\d+(?:\.\d+)?)\s*(kg|lb)(?:\s*x\s*(\d+))?$/.exec(part.trim()) ?? [];
    const own = /^(\d+) reps$/.exec(part.trim())?.[1];
    return weight ? [{ weight: Number(weight), reps: Number(reps ?? 1) }] : own ? [{ weight: null, reps: Number(own) }] : [];
  });
  return sets.length ? { day, name, unit: / lb\b/.test(done) ? 'lb' : 'kg', sets } : null;
}
/** The latest first. */
export const readLog = (notes: Iterable<NoteMeta>, settings: Pick<Settings, 'folders'>): (Logged & { path: NotePath; line: number; raw: string })[] =>
  [...notes]
    .filter((note) => isOfType(note, 'training log', settings))
    .flatMap(({ path, entries = [] }) => entries.flatMap(({ line, text }) => {
      const read = readLogged(text);
      return read ? [{ ...read, path, line, raw: text }] : [];
    }))
    .sort((a, b) => b.day.localeCompare(a.day) || b.line - a.line);

/** Small words and endings that say nothing about which exercise it is. */
const key = (name: string): string => name.toLowerCase().replace(/\(.*?\)/g, '').replace(/\b(?:barbell|machine|the|my)\b/g, '').replace(/[^a-z]+/g, ' ').replace(/sses\b/g, 'ss').replace(/(\w{2,}[^s\s])s\b/g, '$1').trim();
export function isSameExercise(a: string, b: string): boolean {
  const [x, y] = [key(a), key(b)];
  return x === y || (x.length > 4 && y.length > 4 && (x.startsWith(`${y} `) || y.startsWith(`${x} `)));
}

const LEGS = /squat|deadlift|leg press|hip thrust|lunge/i;
/** What to try next: more weight once every set reached the top of its range, otherwise one more repetition. */
export function nextAim({ name, reps, sets }: Exercise, log: Logged[], today: string): string | null {
  const last = log.find((one) => one.day < today && isSameExercise(one.name, name));
  const range = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(reps);
  if (!last || !range) return null;
  const top = Number(range[2] ?? range[1]);
  const low = Number(range[1]);
  const weight = Math.max(...last.sets.map((set) => set.weight ?? 0));
  const best = last.sets.filter((set) => (set.weight ?? 0) === weight);
  if (!weight) return `Last time ${best.map((set) => set.reps).join(', ')}. Try one more in the first set.`;
  const step = (LEGS.test(name) ? 2 : 1) * (last.unit === 'kg' ? 2.5 : 5);
  if (best.length >= Math.min(sets, 2) && best.every((set) => set.reps >= top)) return `Go up to ${weight + step} ${last.unit}. Last time you did ${weight} for ${best.map((set) => set.reps).join(', ')}.`;
  if (best.every((set) => set.reps < low)) return `Take ${Math.max(step, Math.round((weight * 0.9) / 2.5) * 2.5)} ${last.unit}. ${weight} was too heavy for ${low} last time.`;
  return `Stay at ${weight} ${last.unit} and get more than ${best.map((set) => set.reps).join(', ')}.`;
}

/* ---------- Whether a week makes sense ---------- */

export type Muscle = 'chest' | 'back' | 'shoulders' | 'legs' | 'arms' | 'core';
const MUSCLES: [RegExp, Muscle[]][] = [
  [/leg raise|plank|crunch|sit-?up|\bab\b|\babs\b|ab wheel|hollow|dead ?bug|russian twist|woodchop|pallof|core/i, ['core']],
  [/squat|leg press|lunge|leg (?:curl|extension)|hamstring|calf|calves|hip thrust|glute|step-?up/i, ['legs']],
  [/deadlift|good morning|\brdl\b/i, ['legs', 'back']],
  [/triceps?|skull|bicep|curl|push-?down/i, ['arms']],
  [/overhead press|shoulder press|military|arnold|pike|lateral raise|rear delt|face pull|side raise|front raise|upright row|reverse fly/i, ['shoulders']],
  [/row|pull-?ups?|chin-?ups?|pull-?down|pullover|superman/i, ['back', 'arms']],
  [/bench|push-?ups?|chest|dips?|\bfly\b|flyes|pec|floor press|incline press/i, ['chest', 'arms']],
];
export const musclesOf = (name: string): Muscle[] => MUSCLES.find(([pattern]) => pattern.test(name))?.[1] ?? [];

/** Hard sets a week for each muscle. The second muscle of an exercise counts half. */
export function setsByMuscle(days: TrainingDay[]): Record<Muscle, number> {
  const count: Record<Muscle, number> = { chest: 0, back: 0, shoulders: 0, legs: 0, arms: 0, core: 0 };
  for (const { name, sets } of days.flatMap(({ exercises }) => exercises)) musclesOf(name).forEach((muscle, i) => (count[muscle] += i ? sets / 2 : sets));
  return count;
}

/** What is wrong with a week, in words that help to repair it. Empty when nothing is. */
export function checkTraining(days: TrainingDay[], sessions: number | null): string[] {
  const wrong: string[] = [];
  const hard = days.filter(({ exercises }) => exercises.length);
  if (new Set(days.map(({ day }) => day)).size !== days.length) wrong.push('A day of the week is there twice.');
  if (!hard.length) return ['There is no workout in it.'];
  if (hard.length > 6) wrong.push('There is no day of rest.');
  if (sessions && hard.length !== sessions) wrong.push(`They train ${sessions} days a week, and this has ${hard.length}.`);
  for (const { day, exercises } of hard) {
    const sets = exercises.reduce((all, one) => all + one.sets, 0);
    if (sets > 28) wrong.push(`${FULL_DAYS[day]} has ${sets} sets. More than 28 is too much for one workout.`);
    if (exercises.length < 3) wrong.push(`${FULL_DAYS[day]} has fewer than 3 exercises.`);
  }
  const count = setsByMuscle(days);
  for (const muscle of ['chest', 'back', 'legs'] as const) {
    if (count[muscle] < 6) wrong.push(`Only ${count[muscle]} sets a week for the ${muscle}. It takes at least 6.`);
  }
  for (const [muscle, sets] of Object.entries(count)) if (sets > 26) wrong.push(`${sets} sets a week for the ${muscle} are too many.`);
  return wrong;
}
export const inWeek = (days: TrainingDay[]): TrainingDay[] => [...days].sort((a, b) => WEEK.indexOf(a.day) - WEEK.indexOf(b.day));

/** Workouts of the last seven days, for "how is my training going". */
export const daysTrained = (log: Logged[], today: string): number => new Set(log.filter(({ day, name }) => name !== WEIGHT && day > addDays(today, -7) && day <= today).map(({ day }) => day)).size;
