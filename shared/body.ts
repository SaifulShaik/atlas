import type { NoteMeta, Settings } from './types.ts';
import { isOfType, textOf, type Props } from './records.ts';

export type Goal = 'cut' | 'gain' | 'keep';
/** What advice about food and training needs to know. Everything may be missing. It stands in one note, `type: body`. */
export interface Body {
  /** Kilograms and centimetres. */
  weight: number | null;
  height: number | null;
  age: number | null;
  sex: 'male' | 'female' | null;
  goal: Goal | null;
  /** Workouts a week. */
  sessions: number | null;
  equipment: string | null;
  diet: string | null;
  /** Allergies and what they don't eat. */
  avoid: string | null;
  /** Where the food comes from, such as a cafeteria. */
  food: string | null;
  injury: string | null;
}
export const NOBODY: Body = { weight: null, height: null, age: null, sex: null, goal: null, sessions: null, equipment: null, diet: null, avoid: null, food: null, injury: null };

const between = (value: number, low: number, high: number): number | null => (value >= low && value <= high ? Math.round(value * 10) / 10 : null);
const numberOf = (props: Props, name: string): number => Number.parseFloat(textOf(props, name) ?? '');

export function bodyOf(notes: Iterable<NoteMeta>, settings: Pick<Settings, 'folders'>): (Body & { path: string }) | null {
  const note = [...notes].find((one) => isOfType(one, 'body', settings));
  if (!note) return null;
  const { props } = note;
  const [sex, goal] = [textOf(props, 'sex')?.toLowerCase(), textOf(props, 'goal')?.toLowerCase()];
  return {
    path: note.path,
    weight: between(numberOf(props, 'weight'), 30, 300),
    height: between(numberOf(props, 'height'), 120, 230),
    age: between(numberOf(props, 'age'), 10, 100),
    sex: sex === 'male' || sex === 'female' ? sex : null,
    goal: goal === 'cut' || goal === 'gain' || goal === 'keep' ? goal : null,
    sessions: between(numberOf(props, 'sessions'), 1, 7),
    equipment: textOf(props, 'equipment'),
    diet: textOf(props, 'diet'),
    avoid: textOf(props, 'avoid'),
    food: textOf(props, 'food'),
    injury: textOf(props, 'injury'),
  };
}

const KG = /\b(\d{2,3}(?:\.\d+)?)\s?(?:kg|kgs|kilos?|kilograms?)\b/i;
const LB = /\b(\d{2,3}(?:\.\d+)?)\s?(?:lbs?|pounds)\b/i;
const FEET = /\b([4-7])\s?(?:foot|feet|ft|')\s?(?:and )?(\d{1,2})?(?:\s?(?:inches|inch|in\b|"))?/i;
const CM = /\b(1\d{2}|2[0-2]\d)\s?(?:cm|centimet(?:er|re)s?)\b/i;
const METRES = /\b([12][.,]\d{1,2})\s?(?:m|met(?:er|re)s?)\b/i;
const COUNT: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6 };

/** Facts about somebody's body, in plain words of their own. The weight of a barbell is none of them. */
export function readBody(said: string): Partial<Body> {
  const body: Partial<Body> = {};
  const set = <K extends 'weight' | 'height' | 'age' | 'sessions'>(name: K, value: number | null): void => void (value !== null && (body[name] = value));
  // "I weigh 170 pounds", "I'm 170 pounds", "my weight is 78 kilos", but not "I benched 80 kilos".
  const weigh = /\b(?:i weigh(?:ed)?(?: in at)?|my weight(?: is|'s)?(?: now)?|i(?:'m| am)(?: (?:about|around|at|now|like|currently))*)\s+(?:[^.!?\d]{0,16}|[^.!?]{0,40}?\band\s+)(?=(\d(?:[^.!?]|\.\d){0,60}))/gi;
  for (const [, found = ''] of said.matchAll(weigh)) {
    const rest = found.split(/\b(?:bench\w*|squat\w*|deadlift\w*|lift\w*|curl\w*|row\w*|press\w*|trouble|goal|want)\b/i)[0]!;
    const [kg, lb] = [KG.exec(rest), LB.exec(rest)];
    if (kg) set('weight', between(Number(kg[1]), 30, 300));
    else if (lb) set('weight', between(Number(lb[1]) * 0.45359237, 30, 300));
  }
  const [feet, cm, metres] = [FEET.exec(said), CM.exec(said), METRES.exec(said)];
  if (cm) set('height', Number(cm[1]));
  else if (metres) set('height', between(Number(metres[1]!.replace(',', '.')) * 100, 120, 230));
  else if (feet && Number(feet[2] ?? 0) < 12) set('height', between((Number(feet[1]) * 12 + Number(feet[2] ?? 0)) * 2.54, 120, 230));
  const age = /\b(?:i(?:'m| am)|i just turned|my age is)\s+(\d{2})(?:\s+years?(?: old)?|(?=\s*(?:[,.!?]|and\b|$)))/i.exec(said) ?? /\b(\d{2})[- ]years?[- ]old\b/i.exec(said) ?? /\b(?:male|man|guy|boy|female|woman|girl),?\s+(\d{2})(?=\s*(?:[,.]\s|$))/i.exec(said);
  if (age) set('age', between(Number(age[1]), 10, 100));
  const sex = /\b(?:i(?:'m| am) (?:a |an )?(?:\d{2}[- ]year[- ]old )?)(male|man|guy|boy|dude|female|woman|girl)\b/i.exec(said)?.[1]?.toLowerCase() ?? /(?:^|[,.]\s*|\band )(male|female)(?=\s*(?:[,.]|and\b|$))/i.exec(said)?.[1]?.toLowerCase();
  if (sex) body.sex = /^(?:female|woman|girl)$/.test(sex) ? 'female' : 'male';
  if (/\b(?:shredded|ripped|lean(?:er)?|lose (?:some |the )?(?:weight|fat|my belly)|cut(?:ting)?(?: down| phase)?|burn fat|six[- ]?pack|abs to show|visible abs|(?:see|show) my abs)\b/i.test(said)) body.goal = 'cut';
  else if (/\b(?:bulk(?:ing)?|gain (?:some )?(?:weight|mass|muscle)|get bigger|put on (?:weight|muscle|size))\b/i.test(said)) body.goal = 'gain';
  const days = /\b([2-6]|two|three|four|five|six) (?:days|times|workouts|sessions) (?:a|per|each|every) week\b/i.exec(said)?.[1]?.toLowerCase();
  if (days) set('sessions', COUNT[days] ?? Number(days));
  return body;
}

export interface Targets {
  /** What the day should bring, and what it would take to stay the same. */
  kcal: number;
  stay: number;
  protein: [number, number];
  goal: Goal;
  /** Why less food would be wrong for this person, or null. */
  careful: string | null;
}

/**
 * Calories and protein for a day, by Mifflin and St Jeor. Null without weight and height. Nobody is told to eat less
 * than their body needs at rest, and somebody young or light is not told to eat less at all.
 */
export function targetsFor({ weight, height, age, sex, goal: wish, sessions }: Body): Targets | null {
  if (weight === null || height === null) return null;
  const rest = 10 * weight + 6.25 * height - 5 * (age ?? 25) + (sex === 'male' ? 5 : sex === 'female' ? -161 : -78);
  const stay = rest * ((sessions ?? 3) >= 6 ? 1.6 : (sessions ?? 3) >= 4 ? 1.5 : 1.4);
  const bmi = weight / (height / 100) ** 2;
  const careful = wish !== 'cut' ? null : age !== null && age < 18 ? 'They are under 18 and still growing, so they should not eat less than they need.' : bmi < 20 ? 'They are light for their height already, so they should build muscle and not eat less.' : null;
  const goal: Goal = careful ? 'keep' : (wish ?? 'keep');
  const floor = Math.max(rest, sex === 'female' ? 1300 : 1500);
  const kcal = goal === 'cut' ? Math.max(floor, stay - Math.min(500, stay * 0.2)) : goal === 'gain' ? stay * 1.1 : stay;
  // Fat needs no protein, so a heavy body counts as a lighter one.
  const lean = bmi > 27 ? 27 * (height / 100) ** 2 : weight;
  const round = (value: number, to: number): number => Math.round(value / to) * to;
  return { kcal: round(kcal, 50), stay: round(stay, 50), protein: [round(lean * 1.6, 5), round(lean * 2.2, 5)], goal, careful };
}

/** The facts as lines for Claude. */
export function describeBody(body: Body): string {
  const parts = [
    body.weight && `Weight: ${body.weight} kg`,
    body.height && `Height: ${body.height} cm`,
    body.age && `Age: ${body.age}`,
    body.sex && `Sex: ${body.sex}`,
    body.goal && `Goal: ${{ cut: 'lose fat, keep muscle', gain: 'gain muscle', keep: 'stay fit' }[body.goal]}`,
    body.sessions && `Workouts a week: ${body.sessions}`,
    body.equipment && `Equipment: ${body.equipment}`,
    body.diet && `Diet: ${body.diet}`,
    body.avoid && `Does not eat: ${body.avoid}`,
    body.food && `Where the food comes from: ${body.food}`,
    body.injury && `Injury or pain: ${body.injury}`,
  ].filter(Boolean);
  return parts.join('\n') || 'Nothing is known about them yet.';
}
