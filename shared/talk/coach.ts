import type { Food, Meal } from '../meals.ts';
import { inWeek, weekdayNamed, type Exercise, type TrainingDay } from '../training.ts';
import { isDay } from '../dates.ts';
import { readTime } from '../times.ts';

export interface Plan {
  title: string;
  days: TrainingDay[];
}
/** What the coach made. The app checks it, writes it down and says it. */
export interface Coached {
  /** The first one is the better one for this person. */
  plans: Plan[];
  because: string;
  meals: { day: string; meals: Meal[]; swaps: string[] } | null;
  /** What they said about themselves, in their own words. */
  facts: Partial<Record<Fact, string>>;
}
export const FACTS = ['equipment', 'diet', 'avoid', 'food', 'injury'] as const;
export type Fact = (typeof FACTS)[number];

type Loose = Record<string, unknown>;
const list = (value: unknown, most: number): Loose[] => (Array.isArray(value) ? value.slice(0, most).filter((one): one is Loose => !!one && typeof one === 'object') : []);
export const plainText = (value: unknown, most: number): string => (typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}[\]<>|#^*_`]+/gu, ' ').replace(/https?:\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, most) : '');
const count = (value: unknown, low: number, high: number): number | null => {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && number >= low && number <= high ? number : null;
};

function readPlan(value: Loose): Plan | null {
  const days = list(value.days, 7).flatMap((one): TrainingDay[] => {
    const day = weekdayNamed(plainText(one.day, 12));
    if (day === null) return [];
    const exercises = list(one.exercises, 12).flatMap((exercise): Exercise[] => {
      const [name, reps, sets] = [plainText(exercise.name, 60).replace(/:/g, ' '), plainText(exercise.reps, 20).replace(/[,()]/g, ' ').replace(/–/g, '-').trim(), count(exercise.sets, 1, 10)];
      return name && reps && sets ? [{ name, reps, sets, rest: count(exercise.rest, 10, 600), note: plainText(exercise.note, 140).replace(/[()]/g, '') || null }] : [];
    });
    return [{ day, name: plainText(one.name, 40) || (exercises.length ? 'Training' : 'Rest'), exercises }];
  });
  return days.length ? { title: plainText(value.title, 60) || 'Training plan', days: inWeek(days) } : null;
}

function readDayOfMeals(value: unknown, today: string): Coached['meals'] {
  if (!value || typeof value !== 'object') return null;
  const from = value as Loose;
  const meals = list(from.meals, 8).flatMap((one): Meal[] => {
    const foods = list(one.foods, 10).flatMap((food): Food[] => {
      const what = plainText(food.what, 120);
      const [kcal, protein, carbs, fat] = [count(food.kcal, 0, 3000), count(food.protein, 0, 300), count(food.carbs, 0, 500), count(food.fat, 0, 200)];
      return what && kcal !== null && protein !== null && carbs !== null && fat !== null ? [{ what, kcal, protein, carbs, fat }] : [];
    });
    const time = readTime(plainText(one.time, 8));
    const name = plainText(one.name, 40).replace(/[()]/g, '');
    return foods.length && name ? [{ name, time: time === null ? null : `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(time % 60).padStart(2, '0')}`, foods }] : [];
  });
  const day = typeof from.day === 'string' && isDay(from.day) && from.day >= today ? from.day : today;
  return meals.length ? { day, meals, swaps: (Array.isArray(from.swaps) ? from.swaps : []).slice(0, 8).map((one) => plainText(one, 200)).filter(Boolean) } : null;
}

export function readCoached(value: Record<string, unknown>, today: string): Coached {
  const facts = (value.facts ?? {}) as Loose;
  return {
    plans: list(value.plans, 2).flatMap((one) => readPlan(one) ?? []),
    because: plainText(value.because, 600),
    meals: readDayOfMeals(value.meals, today),
    facts: Object.fromEntries(FACTS.flatMap((name) => (plainText(facts[name], 200) ? [[name, plainText(facts[name], 200)]] : []))),
  };
}

const PLAN = String.raw`(?:work ?out|training|gym|lifting|exercise|fitness)`;
const FOR_COACH = [
  new RegExp(String.raw`\b(?:make|give|build|create|plan|design|want|need|write|set up|recommend|suggest|change|compare|different|another|new)\b.{0,40}\b${PLAN}(?: (?:plan|split|routine|program|schedule|week))?s?\b`, 'i'),
  /\b(?:make|give|build|create|plan|design|want|need|write|recommend|suggest|change|different|another|new)\b.{0,40}\b(?:meal ?plan|diet plan|meals? for|food plan|what to eat)\b/i,
  /\bwhat (?:should|can|do|could) i (?:eat|have for (?:breakfast|lunch|dinner))\b/i,
  /\b(?:get|getting|be|become|look) (?:\w+ )?(?:shredded|ripped|jacked|lean|toned)\b/i,
];
/** Clear enough to go to the coach at once. That saves asking the small model where it belongs. */
export const isForCoach = (said: string): boolean => FOR_COACH.some((pattern) => pattern.test(said)) && !/\b(?:open|remind me|calendar|add .+ to my (?:list|routine|tasks))\b/i.test(said);
