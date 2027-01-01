import { addDays, fromDay, toDay } from '../dates.ts';
import { DAY_LIST, EVERY_DAY, readDays, WEEK, weekdayOf, type Weekday } from '../repeats.ts';
import { readMoments } from './desk.ts';
import { listed, sayTime, wordsIn } from './words.ts';

/** Something Atlas does by itself at a certain time, in the words of the person. It can look and tell, and change nothing. */
export interface Order {
  id: string;
  /** Minutes since midnight. */
  at: number;
  days: Weekday[];
  say: string;
  /** Said out loud, and not only shown. */
  aloud: boolean;
  /** When it was made, and the time it was done for last. */
  since: number;
  ran: number | null;
  /** What came of it the last time. */
  last: string | null;
}

export const MOST_ORDERS = 8;
const LONGEST = 300;
/** So late it is still done, such as when the Mac was asleep. */
const LATE = 4 * 3600_000;

const MINUTES = 24 * 60;
const momentOn = (day: string, at: number): number => {
  const date = fromDay(day);
  date.setHours(Math.floor(at / 60), at % 60, 0, 0);
  return date.getTime();
};

/** The time it has to be done for now, or null. */
export function dueFor({ at, days, since, ran }: Order, now: number): number | null {
  const today = toDay(new Date(now));
  for (const day of [today, addDays(today, -1)]) {
    const moment = momentOn(day, at);
    if (moment > now || !days.includes(weekdayOf(day))) continue;
    return moment > since && moment > (ran ?? 0) && now - moment <= LATE ? moment : null;
  }
  return null;
}

/** When the next one has to be done. */
export function nextDue(orders: Order[], now: number): number | null {
  const today = toDay(new Date(now));
  const all = orders.flatMap(({ at, days }) => Array.from({ length: 8 }, (_, i) => addDays(today, i)).filter((day) => days.includes(weekdayOf(day))).map((day) => momentOn(day, at)).filter((moment) => moment > now));
  return all.length ? Math.min(...all) : null;
}

/** Checks what comes from a file or a page. */
export function readOrders(value: unknown): Order[] {
  const seen = new Set<string>();
  return (Array.isArray(value) ? value : []).slice(0, MOST_ORDERS).flatMap((one: Record<string, unknown> | null) => {
    const { id, at, days, say, aloud, since, ran, last } = one ?? {};
    const all = WEEK.filter((day) => Array.isArray(days) && days.includes(day));
    if (typeof id !== 'string' || !/^[\w-]{1,40}$/.test(id) || seen.has(id) || !Number.isInteger(at) || (at as number) < 0 || (at as number) >= MINUTES || !all.length || typeof say !== 'string' || !say.trim() || say.length > LONGEST) return [];
    seen.add(id);
    return [{ id, at: at as number, days: all, say: say.replace(/\s+/g, ' ').trim(), aloud: aloud === true, since: Number.isFinite(since) ? (since as number) : 0, ran: typeof ran === 'number' && Number.isFinite(ran) ? ran : null, last: typeof last === 'string' ? last.slice(0, 1200) : null }];
  });
}

/* ---------- What people say ---------- */

export type OrderCommand =
  | { do: 'order'; order: Pick<Order, 'at' | 'days' | 'say' | 'aloud'> }
  | { do: 'orders' }
  | { do: 'noOrder'; ids: string[] };

const PART = String.raw`(morning|afternoon|evening|night)`;
/** "On Mondays" comes again and again. "On Monday" is one day, and nothing for here. */
const MONDAYS = String.raw`(?:mon|tues|wednes|thurs|fri|satur|sun)days`;
const DAYS = String.raw`(?:(?:every|each)(?: single)? (?:day|weekday|weekend|${DAY_LIST})(?: ${PART})?|(?:every|each)(?: single)? ${PART}|daily|on (?:weekdays|weekends|${MONDAYS}(?:(?:,| and|, and) ${MONDAYS})*)|weekdays)`;
const HOUR = String.raw`(?:at |around )(?:noon|midday|midnight|(?:\d{1,2}(?:[:. ][0-5]\d)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?: (?:fifteen|thirty|forty five))?(?: ?(?:a\.?m\b\.?|p\.?m\b\.?|o'?clock))?(?: in the (?:morning|afternoon|evening)| at night)?)`;
const FRONT = new RegExp(String.raw`^(?:${HOUR} )?(?:${DAYS})(?: ${HOUR})?(?=[\s,])`, 'i');
const BACK = new RegExp(String.raw`[\s,]+(?:${HOUR} )?(?:${DAYS})(?: ${HOUR})?$`, 'i');
/** Something to look up, read or show. "Every morning at 7 I run" is a habit, and "remind me" belongs to the routine. */
const ASKING = /^(?:check|look|see (?:if|whether|what)|tell me|let me know|read|give me|show me|find|search|research|summari[sz]e|brief me|open|pull up|start my day|go (?:through|over|to)|run me through|what|whats|what's|is there|are there|do i have|how)\b/i;
const TELLING = /^(?:tell me|let me know|read|give me|brief me|start my day|run me through|what|whats|what's|is there|are there|do i have|how)\b|\b(?:out loud|aloud|and tell me|and let me know|and read)\b/i;
const USUAL: Record<string, number> = { morning: 8 * 60, afternoon: 14 * 60, evening: 18 * 60, night: 21 * 60 };

function readWhen(words: string): Pick<Order, 'at' | 'days'> | null {
  const hour = new RegExp(HOUR, 'i').exec(words)?.[0];
  const rest = hour ? words.replace(hour, ' ') : words;
  const part = new RegExp(String.raw`\b${PART}\b`, 'i').exec(rest)?.[1]?.toLowerCase();
  const days = rest.replace(new RegExp(String.raw`\b(?:every|each|single|on|${PART})\b`, 'gi'), ' ').replace(/,/g, ' , ').replace(/\s+/g, ' ').replace(/^[ ,]+|[ ,]+$/g, '').replace(/day\b/i, (all, _at: number, whole: string) => (whole === 'day' ? 'daily' : all));
  const on = !days || /^daily$/i.test(days) ? EVERY_DAY : readDays(days.replace(/^weekdays?$/i, 'weekdays').replace(/^weekends?$/i, 'weekends').replace(/days$/i, (all) => (/^week/i.test(days) ? all : 'day')));
  if (!on) return null;
  if (!hour) return { at: USUAL[part ?? 'morning']!, days: on };
  const clock = hour.replace(/^(?:at|around) /i, '').replace(/ fifteen\b/i, ':15').replace(/ thirty\b/i, ':30').replace(/ forty five\b/i, ':45');
  const moments = readMoments(part && !/[ap]\.?m|in the|at night|noon|mid/i.test(clock) ? `${clock} ${part === 'morning' ? 'am' : 'pm'}` : clock);
  if (!moments) return null;
  // "At 8" is the morning, and "at 3" is not the night.
  return { at: moments.find((minutes) => minutes >= 5 * 60) ?? moments[0]!, days: on };
}

const LIST = /^(?:what (?:jobs|checks|things) (?:do you|are you) (?:have|do|doing|running|run)(?: (?:for me|by yourself|on your own|every day|regularly))*|what do you do (?:by yourself|on your own|every (?:day|morning))(?: for me)?|(?:show me|list|what are|what's on|tell me) (?:my |your |the |all )*(?:scheduled|regular|standing|daily|automatic|recurring) (?:jobs|orders|checks|tasks you do)|what(?:'s| is) scheduled)$/i;
const NONE = /^(?:stop|cancel|delete|remove|end|turn off|switch off) (?:(?:all|the|my|your|of) )*(?:scheduled|regular|standing|daily|automatic|recurring) (?:jobs?|orders?|checks?)$/i;
const STOP = new RegExp(String.raw`^(?:stop|cancel|end|quit|remove|delete|don't|do not|no longer|turn off) (.+?)(?:[\s,]+(?:anymore|any more|${DAYS})(?: ${HOUR})?)+$`, 'i');
/** Words that every order has. */
const COMMON = new Set(['check', 'tell', 'look', 'show', 'read', 'give', 'anything', 'something', 'what', 'whats', 'new', 'and', 'the', 'for', 'about', 'job', 'every']);
const close = (a: string, b: string): boolean => a === b || (Math.min(a.length, b.length) > 3 && (a.startsWith(b.slice(0, -1)) || b.startsWith(a.slice(0, -1))));

/** The orders that somebody means with "checking my email". */
export function ordersAbout(words: string, orders: Order[]): Order[] {
  const wanted = wordsIn(words).map((word) => word.replace(/ing$/, '')).filter((word) => word.length > 2 && !COMMON.has(word));
  const scored = orders.map((order) => ({ order, hits: wanted.filter((word) => wordsIn(order.say).some((other) => close(word, other))).length }));
  const best = Math.max(0, ...scored.map(({ hits }) => hits));
  return best ? scored.filter(({ hits }) => hits === best).map(({ order }) => order) : [];
}

export function readOrder(text: string, orders: Order[]): OrderCommand | null {
  if (LIST.test(text)) return { do: 'orders' };
  if (NONE.test(text)) return { do: 'noOrder', ids: orders.map(({ id }) => id) };
  const stopped = STOP.exec(text)?.[1];
  const found = stopped ? ordersAbout(stopped, orders) : [];
  if (found.length) return { do: 'noOrder', ids: found.map(({ id }) => id) };
  const front = FRONT.exec(text);
  const match = front ?? BACK.exec(text);
  if (!match) return null;
  const say = text.replace(match[0], ' ').replace(/^[\s,]+(?:i want you to |please |you should |can you |could you )*|[\s,]+$/gi, '').replace(/\s+/g, ' ');
  // "What do I have on Mondays" and "show me what I do every Monday" are questions of now.
  const isNow = !front && (/^(?:what|is there|are there|do i have|how)/i.test(say) || (!/^(?:check|look|research|search|read|see)\b/i.test(say) && !new RegExp(`${HOUR}|${PART}`, 'i').test(match[0])));
  const when = !isNow && ASKING.test(say) && (say.includes(' ') || /^brief/i.test(say)) && say.length <= LONGEST ? readWhen(match[0]) : null;
  return when && { do: 'order', order: { ...when, say, aloud: TELLING.test(say) } };
}

/** "every weekday at 8 am" */
export function sayWhen({ at, days }: Pick<Order, 'at' | 'days'>): string {
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const isWork = days.length === 5 && !days.includes(0) && !days.includes(6);
  const which = days.length === 7 ? 'day' : isWork ? 'weekday' : days.length === 2 && days.includes(0) && days.includes(6) ? 'weekend day' : listed(WEEK.filter((day) => days.includes(day)).map((day) => names[day]!));
  return `every ${which} at ${sayTime(at)}`;
}
