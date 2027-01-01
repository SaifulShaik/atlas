import { addDays, daysBetween } from './dates.ts';
import { weekdayOf } from './repeats.ts';
import { onDay } from './talk/words.ts';

/** What is going on outside of the notes: the weather, and the news. */

/** A place somebody lives in, as the weather service knows it. */
export interface City {
  name: string;
  country: string;
  lat: number;
  lon: number;
}

export interface WeatherDay {
  day: string;
  /** What the sky does, as a number of the World Meteorological Organization. */
  code: number;
  /** Degrees, in the unit of the whole. */
  high: number;
  low: number;
  /** Chance of rain or snow in percent. */
  wet: number;
}
export interface Weather {
  city: string;
  unit: 'C' | 'F';
  now: { degrees: number; feels: number; code: number; wind: number } | null;
  days: WeatherDay[];
}

export interface Headline {
  title: string;
  link: string;
  from: string;
}
/** Null for what nobody has asked for, or what could not be reached. */
export interface Outside {
  weather: Weather | null;
  news: Headline[];
}
export const NO_OUTSIDE: Outside = { weather: null, news: [] };

/** Where headlines can come from. Only these, so that no note and no page can send Atlas anywhere else. */
export const FEEDS = [
  { id: 'bbc-world', name: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  { id: 'cbc', name: 'CBC', url: 'https://www.cbc.ca/webfeed/rss/rss-topstories' },
  { id: 'npr', name: 'NPR', url: 'https://feeds.npr.org/1001/rss.xml' },
  { id: 'guardian', name: 'The Guardian', url: 'https://www.theguardian.com/world/rss' },
  { id: 'bbc-business', name: 'BBC Business', url: 'https://feeds.bbci.co.uk/news/business/rss.xml' },
  { id: 'bbc-tech', name: 'BBC Technology', url: 'https://feeds.bbci.co.uk/news/technology/rss.xml' },
  { id: 'hacker-news', name: 'Hacker News', url: 'https://news.ycombinator.com/rss' },
  { id: 'bbc-sport', name: 'BBC Sport', url: 'https://feeds.bbci.co.uk/sport/rss.xml' },
] as const;
export type FeedId = (typeof FEEDS)[number]['id'];

/* ---------- Weather ---------- */

const SKIES: [number, string][] = [[0, 'clear'], [1, 'mostly clear'], [2, 'partly cloudy'], [3, 'cloudy'], [48, 'foggy'], [57, 'drizzly'], [67, 'rainy'], [77, 'snowy'], [82, 'rainy'], [86, 'snowy'], [99, 'stormy']];
export const sky = (code: number): string => SKIES.find(([most]) => code <= most)?.[1] ?? 'cloudy';
const isSnow = (code: number): boolean => sky(code) === 'snowy';

export type WeatherAsk = 'all' | 'wet' | 'cold';
export interface WeatherQuestion {
  /** Null is the city of the person. */
  city: string | null;
  day: string;
  ask: WeatherAsk;
}

const DAY = String.raw`(?: (?:for |on |this |like )?((?:today|tonight|now|right(?: now)?|outside(?: right(?: now)?| today)?|tomorrow|weekend|next \w+day|(?:mon|tues|wednes|thurs|fri|satur|sun)day)(?: (?:morning|afternoon|evening|night))?))?`;
const PLACE = String.raw`(?: (?:in|for|at) (?!(?:the|today|tonight|tomorrow|now|this|next|my|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b|\d)([\p{L}][\p{L}.' -]{1,40}?))?`;
const ABOUT: [RegExp, WeatherAsk][] = [
  [new RegExp(String.raw`^(?:what(?:'s| is| will)?|whats|how(?:'s| is)?|tell me|give me|check|show me)?(?: be)? ?(?:the |today's |tomorrow's )?(?:weather|forecast|temperature)(?: forecast| report)?(?: (?:going to be|gonna be|be|look|looking|looks))?(?: like)?${PLACE}${DAY}${PLACE}$`, 'iu'), 'all'],
  [new RegExp(String.raw`^(?:tell me )?(?:how|what) the (?:weather|forecast|temperature) (?:is|will be)(?: like)?${PLACE}${DAY}${PLACE}$`, 'iu'), 'all'],
  [new RegExp(String.raw`^(?:what(?:'s| is) it like|how(?:'s| is) it)(?= (?:out|outside)\b)(?: out(?=$| ))?${PLACE}${DAY}$`, 'iu'), 'all'],
  [new RegExp(String.raw`^(?:is it |will it |is it going to |is it gonna |does it )(?:rain(?:ing)?|snow(?:ing)?|be (?:raining|rainy|snowing|wet|dry))${PLACE}${DAY}${PLACE}$`, 'iu'), 'wet'],
  [new RegExp(String.raw`^(?:do i need|should i (?:take|bring)|will i need) (?:an? |my )?(?:umbrella|rain ?coat|rain jacket)${PLACE}${DAY}${PLACE}$`, 'iu'), 'wet'],
  [new RegExp(String.raw`^(?:how (?:cold|warm|hot) (?:is|will) it(?: be)?|(?:is|will) it (?:be )?(?:cold|warm|hot|freezing)|do i need (?:an? |my )?(?:jacket|coat|hat|gloves))${PLACE}${DAY}${PLACE}$`, 'iu'), 'cold'],
];
const NOW = /^(?:now|right(?: now)?|outside|tonight|today)\b/i;

export function readWeather(text: string, today: string, readDay: (words: string) => string | null): WeatherQuestion | null {
  for (const [pattern, ask] of ABOUT) {
    const found = pattern.exec(text);
    if (!found) continue;
    const [, before, when, after] = found;
    const words = when?.replace(/ (?:morning|afternoon|evening|night)$/i, '');
    const day = !words ? (/\btomorrow's\b/i.test(text) ? addDays(today, 1) : today) : NOW.test(words) ? today : /^weekend/i.test(words) ? addDays(today, [6, 0].includes(weekdayOf(today)) ? 0 : 6 - weekdayOf(today)) : readDay(words);
    return day ? { city: before ?? after ?? null, day, ask } : null;
  }
  return null;
}

/** "My city is Toronto" */
const CITY = /^(?:(?:my (?:city|town|home ?town) is|i live in (?=\S+(?: \S+){0,3}$)(?!(?:an?|the|my|one)\b)|set my (?:city|town|location) to|use (?=.+ for the weather$)) ?)(?:now )?([\p{L}][\p{L}.', -]{1,50}?)(?: for the weather)?$/iu;
export const readCity = (text: string): string | null => CITY.exec(text)?.[1]?.replace(/^(?:in|to) /i, '') ?? null;

const degrees = (value: number): string => `${Math.round(value)}${Math.abs(Math.round(value)) === 1 ? ' degree' : ' degrees'}`;
/** "up to 3, and down to minus 2" */
const span = ({ high, low }: WeatherDay): string => `between ${Math.round(low)} and ${degrees(high)}`.replace(/-(\d)/g, 'minus $1');

/** For the ear. */
export function sayWeather(weather: Weather, { city, day, ask }: WeatherQuestion, today: string): string {
  const on = weather.days.find((one) => one.day === day);
  if (!on) return daysBetween(today, day) < 0 ? 'I only know the weather from today on.' : 'I only know the weather of the next seven days.';
  const where = city ? ` in ${weather.city}` : '';
  const when = onDay(day, today);
  const wet = isSnow(on.code) ? 'snow' : 'rain';
  const chance = on.wet >= 60 ? `Yes, probably. There's a ${on.wet} percent chance of ${wet} ${when}${where}.` : on.wet >= 25 ? `Maybe. There's a ${on.wet} percent chance of ${wet} ${when}${where}.` : `Probably not. It should stay dry ${when}${where}.`;
  if (ask === 'wet') return chance;
  const now = day === today ? weather.now : null;
  const feels = now && Math.abs(now.feels - now.degrees) >= 3 ? `, and feels like ${Math.round(now.feels)}`.replace(/-(\d)/, 'minus $1') : '';
  const first = now ? `It's ${degrees(now.degrees).replace(/^-/, 'minus ')} and ${sky(now.code)}${where}${feels}.` : '';
  const rest = `${now ? 'Today' : `${when.charAt(0).toUpperCase()}${when.slice(1)}${where}`} it's ${now && sky(now.code) === sky(on.code) ? '' : `${sky(on.code)}, `}${span(on)}${on.wet >= 25 ? `, with a ${on.wet} percent chance of ${wet}` : ''}.`;
  return [first, ask === 'cold' && now ? `Today it's ${span(on)}.` : rest].filter(Boolean).join(' ');
}

/** One short sentence for the morning. */
export function sayWeatherShort({ now, days }: Weather, today: string): string | null {
  const on = days.find(({ day }) => day === today);
  if (!on) return null;
  const wet = on.wet >= 40 ? ` ${on.wet} percent chance of ${isSnow(on.code) ? 'snow' : 'rain'}${on.wet >= 60 && !isSnow(on.code) ? ', so take an umbrella' : ''}.` : '';
  return `Outside it's ${now ? `${degrees(now.degrees).replace(/^-/, 'minus ')} and ${sky(now.code)}` : sky(on.code)}, ${span(on)} today.${wet}`;
}

/* ---------- News ---------- */

const NEWS = /^(?:(?:what(?:'s| is| are)|whats|tell me|read(?: me)?|give me|show me|any|check)(?: the| today's| my)? ?(?:latest |top |new )?(?:news|headlines)(?: (?:today|this morning|right now))?|what(?:'s| is) (?:happening|going on|new) in the (?:world|news)|what(?:'s| is) in the (?:news|headlines)(?: (?:today|right now))?|(?:the )?news|(?:the )?headlines)$/i;
export const isNews = (text: string): boolean => NEWS.test(text);

/** A title often ends with the name of its source, and that is no part of it. */
const short = (title: string): string => title.replace(/\s+[|–-]\s+[^|–-]{2,30}$/, '').replace(/[.\s]+$/, '');
export function sayNews(news: Headline[], most = 3): string {
  if (!news.length) return "I can't reach the news right now.";
  return `In the news: ${news.slice(0, most).map(({ title }) => short(title)).join('. ')}.`;
}

/** Headlines that share most of their words are about the same thing. Takes turns between the sources. */
export function mixNews(sources: Headline[][], most = 6): Headline[] {
  const all: Headline[] = [];
  const words = (title: string): Set<string> => new Set(title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 3).map((word) => word.slice(0, 5)));
  for (let i = 0; i < 20 && all.length < most; i++) {
    for (const source of sources) {
      const one = source[i];
      if (!one || all.length >= most) continue;
      const own = words(one.title);
      const isOld = all.some(({ title }) => {
        const other = words(title);
        const shared = [...own].filter((word) => other.has(word)).length;
        return shared >= 2 && shared * 3 >= Math.min(own.size, other.size);
      });
      if (!isOld) all.push(one);
    }
  }
  return all;
}

