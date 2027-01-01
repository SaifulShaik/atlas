import { toDay } from '../../shared/dates.ts';
import { FEEDS, mixNews, type City, type FeedId, type Headline, type Outside, type Weather } from '../../shared/outside.ts';

/** Asked only when somebody wants to know, or has switched it on. Nothing but a place or a fixed address is sent. */
export type Fetch = (url: string, options: { signal: AbortSignal; headers: Record<string, string>; redirect: 'follow' }) => Promise<Response>;

const PATIENCE = 8000;
const MOST = 3 * 1024 * 1024;
const FRESH = 20 * 60_000;

/** An answer is kept for a while, and asked for once however many want it. What failed is asked for again. */
const kept = new Map<string, { at: number; answer: Promise<unknown> }>();
export function forget(): void {
  kept.clear();
}
function once<T>(key: string, ask: () => Promise<T>): Promise<T> {
  const known = kept.get(key);
  if (known && Date.now() - known.at < FRESH) return known.answer as Promise<T>;
  if (kept.size > 200) kept.clear();
  const answer = ask();
  kept.set(key, { at: Date.now(), answer });
  answer.catch(() => kept.get(key)?.answer === answer && kept.delete(key));
  return answer;
}

async function read(url: string, get: Fetch): Promise<string> {
  const response = await get(url, { signal: AbortSignal.timeout(PATIENCE), headers: { 'user-agent': 'Atlas' }, redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
    if ((size += part.length) > MOST) throw new Error('too long');
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
}

const number = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const plain = (value: unknown, most: number): string => (typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}<>[\]]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, most) : '');

/** The best known place with this name. Null when there is none. */
export function findCity(name: string, get: Fetch = fetch): Promise<City | null> {
  // "Paris, Texas" is the one in Texas.
  const [city = '', ...more] = name.split(',').map((part) => part.trim());
  return once(`city ${name.toLowerCase()}`, async () => {
    const answer = JSON.parse(await read(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=10&language=en&format=json`, get)) as { results?: Record<string, unknown>[] };
    const wanted = more.join(' ').toLowerCase();
    const found = (answer.results ?? []).flatMap((one) => {
      const [lat, lon] = [number(one.latitude), number(one.longitude)];
      return lat === null || lon === null ? [] : [{ city: { name: plain(one.name, 60), country: plain(one.country_code, 2).toUpperCase(), lat, lon }, about: [one.country, one.country_code, one.admin1].map((text) => plain(text, 60).toLowerCase()) }];
    });
    return (wanted ? found.find(({ about }) => about.some((text) => text && (text === wanted || text.includes(wanted)))) : found[0])?.city ?? null;
  });
}

/** Where people count in Fahrenheit. */
const FAHRENHEIT = new Set(['US', 'BS', 'BZ', 'KY', 'PW', 'LR']);

export function weatherIn(city: City, get: Fetch = fetch): Promise<Weather> {
  const unit = FAHRENHEIT.has(city.country) ? 'F' : 'C';
  const query = new URLSearchParams({
    latitude: city.lat.toFixed(2),
    longitude: city.lon.toFixed(2),
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto',
    forecast_days: '8',
    ...(unit === 'F' && { temperature_unit: 'fahrenheit' }),
  });
  return once(`weather ${query}`, async () => {
    const { current, daily } = JSON.parse(await read(`https://api.open-meteo.com/v1/forecast?${query}`, get)) as { current?: Record<string, unknown>; daily?: Record<string, unknown[]> };
    const days = (daily?.time ?? []).flatMap((day, i) => {
      const [code, high, low] = ['weather_code', 'temperature_2m_max', 'temperature_2m_min'].map((name) => number(daily?.[name]?.[i]));
      return typeof day === 'string' && code !== null && high !== null && low !== null ? [{ day, code: code!, high: high!, low: low!, wet: number(daily?.precipitation_probability_max?.[i]) ?? 0 }] : [];
    });
    if (!days.length) throw new Error('no weather');
    const [degrees, feels, code, wind] = ['temperature_2m', 'apparent_temperature', 'weather_code', 'wind_speed_10m'].map((name) => number(current?.[name]));
    return { city: city.name, unit, days, now: degrees === null || code === null ? null : { degrees: degrees!, feels: feels ?? degrees!, code: code!, wind: wind ?? 0 } };
  });
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', pound: '£', euro: '€' };
const unescape = (text: string): string =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,8}));/gi, (all, decimal?: string, hex?: string, name?: string) => {
    const code = decimal ? Number(decimal) : hex ? Number.parseInt(hex, 16) : null;
    if (code !== null) return code > 31 && code < 0x110000 && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : ' ';
    return NAMED[name!.toLowerCase()] ?? all;
  });

/** Titles and links of a feed, and nothing else of it. */
export function readFeed(xml: string, from: string): Headline[] {
  return [...xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)].slice(0, 20).flatMap(([, , item = '']) => {
    const inside = (name: string): string => {
      const raw = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(item)?.[1]?.trim() ?? '';
      const data = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(raw)?.[1];
      return data ?? unescape(raw);
    };
    const title = plain(unescape(inside('title').replace(/<[^>]*>/g, ' ')), 200);
    const link = inside('link') || (/<link\b[^>]*\bhref="([^"]+)"/i.exec(item)?.[1] ?? '');
    return title && /^https:\/\/[^\s"<>]{1,1000}$/.test(link) ? [{ title, link, from }] : [];
  });
}

/** Sources that do not answer are left out. */
export async function newsFrom(ids: readonly FeedId[], get: Fetch = fetch): Promise<Headline[]> {
  const feeds = FEEDS.filter(({ id }) => ids.includes(id));
  const all = await Promise.all(feeds.map(({ name, url }) => once(`news ${url}`, async () => {
    const found = readFeed(await read(url, get), name);
    if (!found.length) throw new Error('no news');
    return found;
  }).catch(() => [])));
  return mixNews(all);
}

/** For the morning: only what somebody has switched on. */
export async function outsideFor({ city, news }: { city: City | null; news: readonly FeedId[] }, get: Fetch = fetch): Promise<Outside> {
  const [weather, headlines] = await Promise.all([city ? weatherIn(city, get).catch(() => null) : null, news.length ? newsFrom(news, get) : []]);
  return { weather: weather && weather.days.some(({ day }) => day >= toDay(new Date())) ? weather : null, news: headlines };
}
