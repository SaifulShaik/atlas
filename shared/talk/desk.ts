import { addDays, fromDay } from '../dates.ts';
import { DAY_MINUTES } from '../times.ts';
import { sayDay, sayTime } from './words.ts';

/** Small things people ask an assistant for all day. They need no Claude: timers, alarms, the time, and how loud it is. */
export type DeskCommand =
  /** Seconds from now. Without words it is a plain timer. */
  | { do: 'timer'; after: number; what: string | null }
  /** Minutes since midnight. "At 7" can be two moments of a day, and the next one counts. */
  | { do: 'alarm'; at: number[]; day: string | null }
  /** How long they still run. */
  | { do: 'timers' }
  | { do: 'noTimers' }
  | { do: 'volume'; volume: Volume }
  | { do: 'clock'; ask: 'time' | 'day' }
  | { do: 'help' };

/** In percent. `by` goes up or down from where it is. */
export type Volume = { to: number } | { by: number } | { isMuted: boolean };

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const NUMBER = new RegExp(String.raw`\b(?:(${TENS.join('|')})(?:[ -](${ONES.slice(1, 10).join('|')}))?|(${ONES.slice(1).join('|')}))(?: hundred)?\b`, 'gi');

/** "twenty five dollars" becomes "25 dollars". For places where a number has to stand. */
export const digits = (text: string): string =>
  text.replace(NUMBER, (all, ten?: string, one?: string, small?: string) => {
    const value = small ? ONES.indexOf(small.toLowerCase()) : (TENS.indexOf(ten!.toLowerCase()) + 2) * 10 + (one ? ONES.indexOf(one.toLowerCase()) : 0);
    return String(/hundred$/i.test(all) ? value * 100 : value);
  });

const UNITS: [RegExp, number][] = [[/^h(?:ours?|rs?)?$/i, 3600], [/^m(?:in(?:ute)?s?)?$/i, 60], [/^s(?:ec(?:ond)?s?)?$/i, 1]];
/** So long a timer can run. Further away it is something for the calendar. */
const LONGEST = 24 * 3600;

/** "20 minutes", "an hour and a half", "1 hour 20 minutes", in seconds. Null when it is not only a length. */
export function readDuration(words: string): number | null {
  const text = digits(words.trim().toLowerCase()).replace(/-/g, ' ')
    .replace(/\b(?:an|a|1) (hour|minute) and a half\b/, (_, unit: string) => (unit === 'hour' ? '90 minutes' : '90 seconds'))
    .replace(/\b(\d+) and a half (hour|minute)s?\b/, (_, n: string, unit: string) => `${Number(n) * 60 + 30} ${unit === 'hour' ? 'minutes' : 'seconds'}`)
    .replace(/\bhalf an hour\b|\bhalf hour\b/, '30 minutes')
    .replace(/\bquarter of an hour\b|\ba quarter hour\b/, '15 minutes')
    .replace(/\ba couple(?: of)?\b/, '2')
    .replace(/\ban? (?=hour|minute|second)/, '1 ');
  const parts = [...text.matchAll(/(\d+(?:\.\d+)?) ?([a-z]+)/g)];
  if (!parts.length || text.replace(/(\d+(?:\.\d+)?) ?([a-z]+)/g, '').replace(/\band\b|[\s,]/g, '')) return null;
  let seconds = 0;
  for (const [, count, unit] of parts) {
    const size = UNITS.find(([name]) => name.test(unit!))?.[1];
    if (!size) return null;
    seconds += Number(count) * size;
  }
  seconds = Math.round(seconds);
  return seconds >= 1 && seconds <= LONGEST ? seconds : null;
}

/** The moments of a day that somebody can mean: "7:30 am" is one, "7" can be two. */
export function readMoments(words: string, isMorning = false): number[] | null {
  const text = digits(words.trim().toLowerCase()).replace(/\bo'?clock\b/, '').replace(/\bin the morning\b/, 'am').replace(/\b(?:in the (?:afternoon|evening)|at night|tonight)\b/, 'pm').replace(/\s+/g, ' ').trim();
  if (text === 'noon' || text === 'midday') return [720];
  if (text === 'midnight') return [0];
  const match = /^(\d{1,2})(?:[:. ]([0-5]\d))? ?(a\.?m\.?|p\.?m\.?)?$/.exec(text);
  if (!match) return null;
  const [hour, minute] = [Number(match[1]), Number(match[2] ?? 0)];
  if (match[3]) return hour >= 1 && hour <= 12 ? [((hour % 12) + (match[3].startsWith('p') ? 12 : 0)) * 60 + minute] : null;
  if (hour > 23) return null;
  if (hour === 0 || hour > 12) return [hour * 60 + minute];
  const early = (hour % 12) * 60 + minute;
  return isMorning ? [hour === 12 ? 720 + minute : early] : [early, early + 720];
}

/** The first of these moments that is still to come. */
export function momentFrom(at: number[], day: string | null, now: Date, today: string): Date {
  const moments = (on: string): Date[] => at.map((minutes) => {
    const date = fromDay(on);
    date.setHours(Math.floor(minutes / 60), minutes % 60);
    return date;
  });
  const days = day ? [day] : [today, addDays(today, 1)];
  const all = days.flatMap(moments);
  return all.find((moment) => moment > now) ?? all.at(-1)!;
}

const LENGTH = String.raw`((?:\d|an? |half|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thir|four|fif|six|seven|eigh|nine|twenty|forty)[\w\s.-]*?(?:h|hours?|hrs?|m|mins?|minutes?|s|secs?|seconds?|and a half))`;
const TIMERS: RegExp[] = [
  new RegExp(String.raw`^(?:(?:set|start|put on|make|give me|run|do) )?(?:me )?(?:an? |the |another )?timer (?:for |of |to )?${LENGTH}(?: (?:for|to|called|named) (?:the |my )?(.+))?$`, 'i'),
  new RegExp(String.raw`^(?:(?:set|start|put on|make|give me|run|do) )?(?:me )?(?:an? |the |another )?${LENGTH} timer(?: (?:for|to|called|named) (?:the |my )?(.+))?$`, 'i'),
];
const IN = new RegExp(String.raw`^(?:remind|tell|ping|call) me in ${LENGTH}(?: (?:to|that|about) (.+))?$`, 'i');
const LATER = new RegExp(String.raw`^(?:remind|tell|ping) me (?:to|about) (.+) in ${LENGTH}$`, 'i');
const WAKE_IN = new RegExp(String.raw`^wake me(?: up)? in ${LENGTH}$`, 'i');
const ALARM = /^(?:(?:set|put|make)(?: me)? (?:an? |the |my )?alarm (?:for|at|to)|(wake) me(?: up)?(?: at| for)?|alarm (?:for|at)) (.+)$/i;
const LEFT = /^(?:how (?:much|long)\b.*\btimers?\b.*|how (?:much|long)(?: time| longer)? (?:is left|do i have left|have i got left|left)(?: on it)?|how much (?:time|longer)|(?:check|what(?:'s| is| are)|show(?: me)?) (?:on )?(?:the |my )*(?:timers?|alarms?)(?: at)?|(?:do i have|are there) any (?:timers?|alarms?)(?: (?:on|running|set))?|when does (?:the|my) (?:timer|alarm) (?:end|go off|ring))$/i;
const NONE = /^(?:stop|cancel|delete|turn off|switch off|end|remove|kill|clear|forget) (?:(?:the|my|all|of|that|this|those) )*(?:timers?|alarms?)$/i;

const STEP = 12;
const SOUND = String.raw`(?:(?:the |my )?(?:volume|sound|music|audio|computer|mac|speakers?|it|that|this))`;
const VOLUME: [RegExp, (found: RegExpExecArray) => Volume | null][] = [
  [/^(?:(?:set|put|turn) )?(?:the |my )?(?:volume|sound)(?: (?:up|down))?(?: to| at)? (\d{1,3})(?: ?%| percent)?$/i, ([, to]) => (Number(to) <= 100 ? { to: Number(to) } : null)],
  [new RegExp(String.raw`^(?:turn|bring|crank) ${SOUND} up(?: (a (?:lot|bunch)))?(?: a (?:bit|little))?$|^(?:turn|crank) up ${SOUND}$|^(?:volume|sound) up$|^(?:make it |a (?:bit|little) |go |be )?louder$`, 'i'), ([, lot]) => ({ by: lot ? 3 * STEP : STEP })],
  [new RegExp(String.raw`^(?:turn|bring) ${SOUND} down(?: (a (?:lot|bunch)))?(?: a (?:bit|little))?$|^(?:turn|lower) (?:down )?(?:the |my )?(?:volume|sound|music|audio|it)$|^(?:volume|sound) down$|^(?:make it |a (?:bit|little) |go |be )?quieter$`, 'i'), ([, lot]) => ({ by: lot ? -3 * STEP : -STEP })],
  [/^(?:(?:turn|put|set) )?(?:the |my )?(?:max(?:imum)?|full) (?:volume|sound)$|^(?:turn |put |set )?(?:the |my )?(?:volume|sound)(?: up)?(?: to| at)? (?:the )?(?:max(?:imum)?|full)$/i, () => ({ to: 100 })],
  [/^(?:mute|silence|turn off|switch off) (?:the |my )?(?:volume|sound|computer|mac|audio|speakers?|music)$/i, () => ({ isMuted: true })],
  [/^(?:unmute|turn on|switch on|turn back on) (?:the |my )?(?:volume|sound|computer|mac|audio|speakers?)$|^(?:turn|switch) (?:the |my )?(?:volume|sound|audio) (?:back )?on$|^unmute$/i, () => ({ isMuted: false })],
];

const TIME_IS = /^(?:(?:what|whats|what's|tell me)(?: is)?(?: the)? time(?: is it| it is)?(?: right)?(?: now)?|what time (?:is it|it is)(?: right)?(?: now)?|time)$/i;
const DAY_IS = /^(?:(?:what|whats|what's|tell me)(?: is)? (?:the |today's )?(?:date|day)(?: is it| it is)?(?: today)?(?: right now)?|what(?: day| date)(?: of the week)? is (?:it|today)(?: today)?)$/i;
const HELP = /^(?:help(?: me)?|what (?:can|do) you do|what can i (?:say|ask|ask you|do with you|tell you)|what are you able to do|how do(?:es)? (?:you|this) work)$/i;

/** `hasDesk` says whether this is the Mac app. A browser can keep no timers, and turns nothing up. */
export function readDesk(text: string, { today, hasDesk }: { today: string; hasDesk: boolean }, readDay: (words: string) => string | null): DeskCommand | null {
  if (TIME_IS.test(text)) return { do: 'clock', ask: 'time' };
  if (DAY_IS.test(text)) return { do: 'clock', ask: 'day' };
  if (HELP.test(text)) return { do: 'help' };
  if (!hasDesk) return null;
  for (const [pattern, read] of VOLUME) {
    const found = pattern.exec(digits(text));
    const volume = found && read(found);
    if (volume) return { do: 'volume', volume };
  }
  if (NONE.test(text)) return { do: 'noTimers' };
  if (LEFT.test(text)) return { do: 'timers' };
  for (const [pattern, length, what] of [...TIMERS.map((timer) => [timer, 1, 2] as const), [IN, 1, 2] as const, [LATER, 2, 1] as const, [WAKE_IN, 1, 9] as const]) {
    const found = pattern.exec(text);
    const after = found && readDuration(found[length]!);
    if (after) return { do: 'timer', after, what: pattern === WAKE_IN ? 'wake up' : (found[what]?.trim() ?? null) };
  }
  const alarm = ALARM.exec(text);
  if (!alarm) return null;
  const words = alarm[2]!.replace(/^(?:at|for) /i, '');
  // "7 tomorrow" and "tomorrow at 7".
  for (const [rest, day] of [[words, null], ...halves(words)] as [string, string | null][]) {
    const on = day === null ? null : readDay(day.replace(/^on /i, ''));
    if (day !== null && !on) continue;
    const at = readMoments(rest.replace(/^at /i, ''), !!alarm[1] || (on !== null && on !== today));
    if (at) return { do: 'alarm', at, day: on };
  }
  return null;
}

/** Every way to cut words into a time and a day, whichever comes first. */
const halves = (words: string): [string, string][] => {
  const parts = words.split(' ');
  return parts.slice(1).flatMap((_, i) => {
    const [first, second] = [parts.slice(0, i + 1).join(' '), parts.slice(i + 1).join(' ')];
    return [[first, second], [second, first]] as [string, string][];
  });
};

/* ---------- Saying it ---------- */

const amount = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** "an hour and 20 minutes". Seconds only while they matter. */
export function sayLength(seconds: number): string {
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), Math.round(seconds % 60)];
  const parts = [h > 0 && amount(h, 'hour'), m > 0 && amount(m, 'minute'), s > 0 && seconds < 600 && amount(s, 'second')].filter(Boolean);
  return parts.length ? parts.join(' and ') : amount(0, 'second');
}

/** What is said when it is time. */
export const ringText = (what: string | null, after: number): string => (what === null ? `Time's up. Your ${sayLength(after).replace(/s\b/g, '')} timer is done.` : /^wake up$/i.test(what) ? 'Good morning. Time to get up.' : `Time's up: ${what}.`);

export const sayClock = (ask: 'time' | 'day', now: Date, today: string): string =>
  ask === 'time' ? `It's ${sayTime(now.getHours() * 60 + now.getMinutes())}.` : `It's ${new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(fromDay(today))}.`;

/** "at 7 am tomorrow". */
export function sayMoment(moment: Date, now: Date, today: string): string {
  const day = addDays(today, Math.round((new Date(moment).setHours(12, 0, 0, 0) - new Date(now).setHours(12, 0, 0, 0)) / (DAY_MINUTES * 60_000)));
  return `at ${sayTime(moment.getHours() * 60 + moment.getMinutes())}${day === today ? '' : ` ${sayDay(day, today)}`}`;
}

export const HELP_TEXT =
  'Say "start my day" and I go through it. I keep your calendar, tasks, routine, training, food and money: just tell me what happened or what is coming. I can open apps and websites, look things up, set timers, and do jobs on this Mac. Say "remember that" and I keep it, "research" and I write you a report, or "every weekday at 8" and I look by myself. And "bye Atlas" sends me away.';
