import type { NoteMeta, NotePath, Settings } from './types.ts';
import type { Targets } from './body.ts';
import { dayOf, isOfType } from './records.ts';
import { listed } from './talk/words.ts';

export interface Food {
  /** With how much of it: "2 slices of toast". */
  what: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}
export interface Meal {
  /** "Breakfast". */
  name: string;
  /** "08:00", or null. */
  time: string | null;
  foods: Food[];
}
/** What to eat on a day. One note each, `type: meals`. */
export interface DayOfMeals {
  path: NotePath;
  day: string | null;
  title: string;
  meals: Meal[];
}
export type Sum = Omit<Food, 'what'>;

const plain = (text: string): string => text.replace(/[|\n[\]<>#]+/g, ' ').replace(/\s+/g, ' ').trim();
export const sumOf = (meals: Meal[]): Sum => {
  const foods = meals.flatMap((meal) => meal.foods);
  const add = (key: keyof Sum): number => Math.round(foods.reduce((all, food) => all + food[key], 0));
  return { kcal: add('kcal'), protein: add('protein'), carbs: add('carbs'), fat: add('fat') };
};
export const writeFood = ({ what, kcal, protein, carbs, fat }: Food): string => `${plain(what)} | ${Math.round(kcal)} kcal | ${Math.round(protein)} g protein | ${Math.round(carbs)} g carbs | ${Math.round(fat)} g fat`;
export function readFood(text: string): Food | null {
  const [what = '', ...rest] = text.split('|').map((part) => part.trim());
  const find = (pattern: RegExp): number => Number(pattern.exec(rest.join(' | '))?.[1] ?? 0);
  return what ? { what, kcal: find(/(\d+) kcal/), protein: find(/(\d+) g protein/), carbs: find(/(\d+) g carbs/), fat: find(/(\d+) g fat/) } : null;
}
export const writeMeals = (meals: Meal[]): string => meals.map(({ name, time, foods }) => `## ${plain(name)}${time ? ` (${time})` : ''}\n\n${foods.map((food) => `- ${writeFood(food)}`).join('\n')}\n`).join('\n');

export const readMeals = (notes: Iterable<NoteMeta>, settings: Pick<Settings, 'folders'>): DayOfMeals[] =>
  [...notes]
    .filter((note) => isOfType(note, 'meals', settings))
    .map(({ path, title, props, headings, entries = [] }) => ({
      path,
      title,
      day: dayOf(props, 'day'),
      meals: headings.flatMap(({ text }) => {
        const [, name = text, time] = /^(.*?)\s*(?:\((\d{1,2}:\d{2})\))?$/.exec(text) ?? [];
        const foods = entries.filter(({ part, text: line }) => part === text && line.includes('|')).flatMap((entry) => readFood(entry.text) ?? []);
        return foods.length ? [{ name, time: time ?? null, foods }] : [];
      }),
    }))
    .sort((a, b) => (b.day ?? '').localeCompare(a.day ?? ''));

/** Words of an allergy or a diet, and foods that go against them. */
const HIDES: [RegExp, RegExp][] = [
  [/\b(?:dairy|lactose|milk)\b/i, /\b(?:milk|cheese|yog(?:h)?urt|whey|butter|cream|cottage|parmesan|mozzarella|feta|cheddar|skyr|kefir)\b/i],
  [/\b(?:nuts?|peanuts?)\b/i, /\b(?:nuts?|peanuts?|almonds?|cashews?|walnuts?|pecans?|pistachios?|hazelnuts?|trail mix)\b/i],
  [/\b(?:gluten|celiac|coeliac|wheat)\b/i, /\b(?:bread|toast|pasta|bagel|wrap|tortilla|noodles?|couscous|pita|buns?|crackers?|pancakes?|waffles?)\b/i],
  [/\beggs?\b/i, /\b(?:eggs?|omelettes?|omelets?|frittata)\b/i],
  [/\b(?:pork|halal|kosher)\b/i, /\b(?:pork|ham|bacon|prosciutto|pepperoni|salami|chorizo)\b/i],
  [/\b(?:fish|seafood)\b/i, /\b(?:fish|salmon|tuna|cod|tilapia|shrimps?|prawns?|sardines?|seafood)\b/i],
  [/\bshellfish\b/i, /\b(?:shrimps?|prawns?|crab|lobster|mussels?|clams?)\b/i],
  [/\bsoy\b/i, /\b(?:soy|tofu|tempeh|edamame)\b/i],
  [/\bbeef\b/i, /\b(?:beef|steak|burger)\b/i],
  [/\bvegetarian\b/i, /\b(?:chicken|beef|steak|pork|ham|bacon|turkey|fish|salmon|tuna|cod|shrimps?|lamb|meat(?:balls?)?|sausages?)\b/i],
  [/\bvegan\b/i, /\b(?:chicken|beef|steak|pork|ham|bacon|turkey|fish|salmon|tuna|cod|shrimps?|lamb|meat(?:balls?)?|sausages?|eggs?|omelettes?|milk|cheese|yog(?:h)?urt|whey|butter|honey|cottage)\b/i],
];
/** "Oat milk" and "vegan cheese" are fine without dairy, and "gluten-free bread" without wheat. */
const INSTEAD = /\b(?:oat|soy|soya|almond|coconut|rice|pea|plant(?:[- ]based)?|vegan|vegetarian|veggie|dairy[- ]free|lactose[- ]free|gluten[- ]free|egg[- ]free|nut[- ]free|turkey|beef|chicken|peanut|almond|corn|cocoa|halal|black bean|butternut|no|without)\s+(?:\w+\s+)?/i;

export function forbidden(what: string, avoid: string): boolean {
  for (const [said, foods] of HIDES) {
    if (!said.test(avoid)) continue;
    const found = foods.exec(what);
    if (!found) continue;
    const before = what.slice(0, found.index);
    const lead = INSTEAD.exec(before.slice(before.search(/\S+\s+(?:\S+\s+)?$/)));
    if (!lead) return true;
    // "Chicken eggs" and "beef burger" say what is in it.
    if (foods.test(lead[0]) || (/^(?:turkey|beef|chicken|soy|soya|almond|peanut)/i.test(lead[0]) && !/milk|butter|bacon|ham|yog|cheese/i.test(found[0]))) return true;
  }
  const own = avoid.toLowerCase().match(/[a-z]{4,}/g) ?? [];
  const words = what.toLowerCase().match(/[a-z]{4,}/g) ?? [];
  const singular = (word: string): string => word.replace(/(?:es|s)$/, '');
  return own.some((word) => !/^(?:allergic|allergy|allergies|gluten|dairy|lactose|vegan|vegetarian|halal|kosher|intolerant|milk|nuts?|does|dont|like|hate|hates|dislikes|food|free|none|nothing|anything|with|from|that|eat|eats)$/.test(word) && words.some((other) => singular(other) === singular(word)));
}

/** What is wrong with a day of meals. Empty when nothing is. */
export function checkMeals(meals: Meal[], targets: Targets | null, avoid: string | null): string[] {
  const wrong: string[] = [];
  const sum = sumOf(meals);
  if (meals.length < 3) wrong.push('A day needs at least three meals.');
  for (const { what, kcal, protein, carbs, fat } of meals.flatMap((meal) => meal.foods)) {
    const real = protein * 4 + carbs * 4 + fat * 9;
    if (Math.abs(real - kcal) > Math.max(40, kcal * 0.25)) wrong.push(`"${what}" says ${kcal} kcal, but its protein, carbs and fat make ${Math.round(real)}.`);
    if (avoid && forbidden(what, avoid)) wrong.push(`"${what}" is something they do not eat (${avoid}).`);
  }
  if (targets) {
    const off = sum.kcal - targets.kcal;
    if (Math.abs(off) > targets.kcal * 0.06) wrong.push(`The day has ${sum.kcal} kcal and should have about ${targets.kcal}. ${off > 0 ? 'Take away' : 'Add'} about ${Math.abs(off)}.`);
    if (sum.protein < targets.protein[0]) wrong.push(`The day has ${sum.protein} g of protein and needs ${targets.protein[0]} to ${targets.protein[1]}.`);
    if (sum.protein > targets.protein[1] * 1.2) wrong.push(`The day has ${sum.protein} g of protein. ${targets.protein[1]} is plenty.`);
    if (sum.fat * 9 < sum.kcal * 0.18) wrong.push('There is too little fat in it. It should be at least a fifth of the calories.');
  } else if (sum.kcal < 1500) wrong.push(`The day has only ${sum.kcal} kcal. That is too little for somebody whose size you do not know.`);
  return wrong;
}

export const sayMeals = (meals: Meal[]): string => meals.map(({ name, foods }) => `${name}: ${listed(foods.map(({ what }) => what))}.`).join(' ');
