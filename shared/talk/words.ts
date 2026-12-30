import { addDays, daysBetween, fromDay } from '../dates.ts';
import { DAY_MINUTES } from '../times.ts';

/** "bread", "bread and milk", "bread, milk and eggs". */
export const listed = (parts: string[]): string => (parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

/** A time the way people say it: "6 am", "2:30 pm", "midnight". */
export function sayTime(minutes: number): string {
  const time = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  if (time === 0) return 'midnight';
  if (time === 720) return 'noon';
  const [hour, rest] = [Math.floor(time / 60), time % 60];
  return `${hour % 12 || 12}${rest ? `:${String(rest).padStart(2, '0')}` : ''} ${hour < 12 ? 'am' : 'pm'}`;
}

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long' });
const date = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

/** A day the way people say it: "today", "tomorrow", "Friday", "Friday 15 January". */
export function sayDay(day: string, today: string): string {
  const ahead = daysBetween(today, day);
  if (ahead === 0) return 'today';
  if (ahead === 1) return 'tomorrow';
  if (ahead === -1) return 'yesterday';
  return (ahead > 0 && ahead < 7 ? weekday : date).format(fromDay(day));
}

/** With the small word in front: "on Friday", but only "today". */
export const onDay = (day: string, today: string): string => (Math.abs(daysBetween(today, day)) < 2 ? sayDay(day, today) : `on ${sayDay(day, today)}`);

/** "in 5 minutes", "in an hour", "in 3 hours". Null when it is too far away to count. */
export function sayWait(minutes: number): string | null {
  if (minutes < 1) return 'now';
  if (minutes < 60) return `in ${minutes === 1 ? 'a minute' : `${minutes} minutes`}`;
  if (minutes < 90) return 'in an hour';
  return minutes < 12 * 60 ? `in ${Math.round(minutes / 60)} hours` : null;
}

/** The next days with their dates, so that nobody has to work out what day a date is. */
export const nextDays = (today: string, count: number): string[] => Array.from({ length: count }, (_, i) => addDays(today, i)).map((day) => `${weekday.format(fromDay(day))} ${day}`);

/* ---------- Whose words these are ---------- */

/** Words that carry no meaning of their own, or that anybody adds when they give a thought a name. */
const COMMON = new Set(
  `a about add after again all also am an and any appointment are as ask at back be because been before begin book bring but buy by call can check come day days did do does doing done down each email event every
  everyone few find finish first fix for from get gets getting give go goes going good got had has have having he her here him his how i idea ideas if in into is issue it its just keep know last less let like list little look make
  making many me meet meeting message minute minutes more morning most much must my need needs new next night no not note notes now of off on once one only open or order other our out over pay per plan please problem put
  read remind reminder say see send session set she should show so some something start still stop take talk task tasks tell text than that the their them then there these they thing things think this those thought thoughts time to
  today tomorrow too tonight trip try up us use very visit want was we week weeks were what when where which while who why will with work would write yes yesterday you your`.split(/\s+/),
);

/** Forms that do not begin like their word. */
const FORMS: Record<string, string> = { ran: 'run', took: 'take', ate: 'eat', slept: 'sleep', woke: 'wake', wrote: 'write', drank: 'drink', went: 'go', bought: 'buy', paid: 'pay', broke: 'break', broken: 'break', swam: 'swim', rode: 'ride', thought: 'think', taught: 'teach', made: 'make', met: 'meet', sent: 'send', kept: 'keep', felt: 'feel', learnt: 'learn', spoke: 'speak', built: 'build', cancelled: 'cancel' };

const plain = (word: string): string => word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]s$/, '').replace(/['’]/g, '');

/** Every word of a text, in lower case and without marks. */
export const wordsIn = (text: string): string[] => (text.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu) ?? []).map(plain).map((word) => FORMS[word] ?? word);

/** "running" and "runs" are "run", as far as it matters here. */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (/^\d/.test(a) || /^\d/.test(b)) return false;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  if (short.length < 3 || long.length - short.length > 5) return false;
  const stem = short.length > 4 ? short.replace(/(?:e|y|ies|es|s)$/, '') : short;
  return long.startsWith(stem);
}

const HOURS = ['twelve', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];

/** Whether somebody said this time of day, in digits or in words. "Every morning" is no time, and Claude likes to make one of it. */
export function isTimeSaid(minutes: number, said: string): boolean {
  const own = new Set(wordsIn(said).map((word) => word.replace(/^0(?=\d)/, '').replace(/^(\d{1,2})(?:am|pm|h)$/, '$1')));
  if (minutes % 720 === 0 && ['noon', 'midday', 'midnight'].some((word) => own.has(word))) return true;
  const hour = Math.floor(minutes / 60);
  // "A quarter to seven" names the hour after it, and "630" is said without a break.
  const hours = [hour, ...(minutes % 60 > 30 ? [hour + 1] : [])];
  const short = String(minutes % 60).padStart(2, '0');
  return hours.some((one) => own.has(String(one)) || own.has(String(one % 12 || 12)) || own.has(HOURS[one % 12]!)) || own.has(`${hour}${short}`) || own.has(`${hour % 12 || 12}${short}`);
}

const ONES = [...HOURS.slice(1), 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** Whether somebody said this number, in digits or in words. */
export function isNumberSaid(value: number, said: string): boolean {
  const numbers = (said.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((text) => Number(text.replaceAll(',', '')));
  if (numbers.includes(value)) return true;
  // "12 dollars and 50 cents"
  if (value % 1 && numbers.includes(Math.floor(value)) && numbers.includes(Math.round((value % 1) * 100))) return true;
  const words = wordsIn(said);
  if (value < 20) return words.includes(ONES[value - 1] ?? '');
  const [ten, one] = [TENS[Math.floor(value / 10) - 2], ONES[(value % 10) - 1]];
  return value < 100 && !!ten && words.some((word, i) => word === ten && (value % 10 === 0 || words[i + 1] === one));
}

/**
 * Whether a text is made of words the person has said. Claude proposes names and texts, and a note could have talked
 * it into them. Two of three words that mean something must come from the person, and at least one.
 */
export function isSaid(text: string, said: string): boolean {
  const own = new Set(wordsIn(said));
  const all = [...new Set(wordsIn(text))];
  const telling = all.filter((word) => !COMMON.has(word));
  // "Take a day off" has only common words. Then all of them must have been said.
  if (!telling.length) return all.length > 0 && all.every((word) => own.has(word));
  const heard = telling.filter((word) => own.has(word) || [...own].some((other) => sameWord(word, other)));
  return heard.length > 0 && heard.length * 3 >= telling.length * 2;
}
