import { sayNews, sayWeatherShort, type Outside } from '../outside.ts';
import type { Thing } from '../schedule.ts';
import { sumOf, type Meal } from '../meals.ts';
import type { TrainingDay } from '../training.ts';
import { readTime } from '../times.ts';
import { listed, sayTime } from './words.ts';

/** The parts of the view of a day. Each is lit while Atlas talks about it. */
export type Part = 'weather' | 'news' | 'events' | 'training' | 'food' | 'routine' | 'tasks' | 'money';

/** One sentence, and what it is about. */
export interface Line {
  part: Part | null;
  text: string;
}

/** What is known about a day. Everything comes from the notes. */
export interface DayFacts {
  /** Minutes since midnight. */
  minutes: number;
  name: string;
  /** Everything on the day, see `whatIsOn()`. */
  things: Thing[];
  /** Open tasks from before today, and those of today. */
  late: string[];
  due: string[];
  /** Null without a plan. A day without exercises is a day of rest. */
  training: TrainingDay | null;
  hasPlan: boolean;
  /** Days with training among the last seven. */
  trained: number;
  meals: Meal[];
  /** What is paid today or tomorrow. */
  paying: { title: string; when: string }[];
  /** Weather and news, if somebody wants them. */
  outside?: Outside;
}

const count = (n: number, one: string, many = `${one}s`): string => `${['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] ?? n} ${n === 1 ? one : many}`;
const at = ({ title, start }: Pick<Thing, 'title' | 'start'>): string => (start === null ? title : `${title} at ${sayTime(start)}`);

export const hello = (minutes: number): string => (minutes < 4 * 60 ? 'You are up late' : minutes < 12 * 60 ? 'Good morning' : minutes < 18 * 60 ? 'Good afternoon' : 'Good evening');

/** What still comes, and what has no time. */
export const eventsLeft = ({ things, minutes }: Pick<DayFacts, 'things' | 'minutes'>): Thing[] => things.filter((thing) => thing.kind === 'event' && (thing.start === null || (thing.end ?? thing.start) >= minutes));

function sayEvents(facts: DayFacts): string {
  const events = eventsLeft(facts);
  if (!events.length) return facts.things.some(({ kind }) => kind === 'event') ? 'Everything in your calendar is behind you.' : 'Nothing in your calendar.';
  return events.length > 3 ? `${count(events.length, 'event')}. First is ${at(events[0]!)}.` : `${count(events.length, 'event')}: ${listed(events.map(at))}.`;
}

function sayTraining({ training, hasPlan, trained }: DayFacts): string | null {
  if (!hasPlan) return null;
  if (!training?.exercises.length) return trained >= 3 ? 'No training today. You earned it.' : 'No training today.';
  return `Training is ${training.name}: ${training.exercises.length === 1 ? 'one exercise' : `${training.exercises.length} exercises`}, ${training.exercises.reduce((sum, { sets }) => sum + sets, 0)} sets.`;
}

function sayFood({ meals, minutes }: DayFacts): string | null {
  if (!meals.length) return null;
  const { kcal, protein } = sumOf(meals);
  const next = meals.find(({ time }) => (readTime(time ?? '') ?? -1) >= minutes);
  return `Food is planned: ${Math.round(kcal).toLocaleString('en-GB')} calories and ${Math.round(protein)} grams of protein.${next ? ` Next is ${next.name.toLowerCase()}${next.time ? ` at ${sayTime(readTime(next.time)!)}` : ''}.` : ''}`;
}

function sayRoutine({ things, minutes }: DayFacts): string | null {
  const steps = things.filter((thing) => thing.kind === 'step');
  if (!steps.length) return null;
  const left = steps.filter((thing) => !thing.done);
  if (!left.length) return 'Your routine is all done.';
  const next = left.find(({ start }) => start !== null && start >= minutes) ?? left[0]!;
  return `${count(left.length, 'step')} of your routine left. Next, ${at(next)}.`;
}

function sayTasks({ late, due }: DayFacts): string | null {
  if (!late.length && !due.length) return null;
  const parts = [due.length && `${count(due.length, 'task')} due today`, late.length && `${due.length ? late.length : count(late.length, 'task')} late`].filter(Boolean).join(', ');
  const oldest = late[0] ?? due[0]!;
  return `${parts}. ${late.length ? 'The oldest' : 'First'} is "${oldest}".`;
}

const sayMoney = ({ paying }: DayFacts): string | null => (paying.length ? `${listed(paying.map(({ title, when }) => `${title} is paid ${when}`))}.` : null);

/** Something small at the end. The same one all day, so that asking again does not sound like a machine that throws dice. */
function sayEnd({ minutes, late, due, things }: DayFacts, day: string): string {
  const isFree = !late.length && !due.length && !things.some((thing) => (thing.kind === 'step' ? !thing.done : thing.kind === 'event'));
  if (isFree) return 'That is all. Suspiciously quiet.';
  const ends = minutes < 11 * 60 ? ['That is all of it. Coffee first.', 'Everything is ready, except maybe you. Coffee first.', 'That is the day. One thing at a time.'] : minutes < 18 * 60 ? ['That is what is left. You have time.', 'That is the rest of it. One thing at a time.'] : ['That is all. The rest can wait until tomorrow.', 'That is all. Then it is over for today.'];
  return ends[Number(day.replaceAll('-', '')) % ends.length]!;
}

/** The day, one sentence for each part that has something to say. `day` picks the last sentence. */
export function briefing(facts: DayFacts, day: string): Line[] {
  const { weather, news } = facts.outside ?? {};
  const parts: [Part, string | null][] = [
    ['weather', weather ? sayWeatherShort(weather, day) : null],
    ['events', sayEvents(facts)],
    ['training', sayTraining(facts)],
    ['food', sayFood(facts)],
    ['routine', sayRoutine(facts)],
    ['tasks', sayTasks(facts)],
    ['money', sayMoney(facts)],
    ['news', news?.length ? sayNews(news) : null],
  ];
  return [{ part: null, text: `${hello(facts.minutes)}${facts.name ? `, ${facts.name}` : ''}.` }, ...parts.flatMap(([part, text]) => (text ? { part, text } : [])), { part: null, text: sayEnd(facts, day) }];
}

/** "Can I skip the gym?" It never forbids anything, and says what would be skipped. */
export function saySkip({ training, hasPlan, trained }: Pick<DayFacts, 'training' | 'hasPlan' | 'trained'>): string {
  if (!hasPlan) return 'There is no training plan, so there is nothing to skip.';
  if (!training?.exercises.length) return 'No need. Today is a day of rest.';
  const so = trained >= 4 ? `You trained on ${trained} of the last 7 days, so one day off is fine.` : trained > 0 ? `You trained on ${trained === 1 ? 'one' : trained} of the last 7 days. ${training.exercises[0]!.name} alone would count.` : `You have not written down any training for a week. Just do ${training.exercises[0]!.name}, and see.`;
  return `You can ask. It is ${training.name} today. ${so}`;
}

/* ---------- The ring of the day ---------- */

/** A part of a ring with 24 hours. Midnight is at the top. In a box of 200 by 200. */
export function arc(from: number, to: number, radius: number): string {
  // Something short is still something to see, and a whole day is not nothing.
  const end = Math.min(Math.max(to, from + 12), from + 1439);
  const point = (minutes: number): string => {
    const angle = (minutes / 1440) * 2 * Math.PI;
    return `${(100 + radius * Math.sin(angle)).toFixed(2)} ${(100 - radius * Math.cos(angle)).toFixed(2)}`;
  };
  return `M ${point(from)} A ${radius} ${radius} 0 ${end - from > 720 ? 1 : 0} 1 ${point(end)}`;
}
