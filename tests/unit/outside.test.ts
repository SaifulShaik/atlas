import { beforeEach, describe, expect, it } from 'vitest';
import { mixNews, sayNews, sayWeather, sayWeatherShort, type Weather } from '../../shared/outside.ts';
import { understand, type Known } from '../../shared/talk/fast.ts';
import { findCity, forget, newsFrom, outsideFor, readFeed, weatherIn, type Fetch } from '../../server/world/outside.ts';

const today = '2026-12-28'; // a Monday
const known: Known = { today, areas: [], steps: [], noteNamed: () => null };
const say = (text: string) => understand(text, known);
const weather: Weather = {
  city: 'Lisbon',
  unit: 'C',
  now: { degrees: -2.4, feels: -7, code: 3, wind: 20 },
  days: [{ day: today, code: 73, high: 1.2, low: -6, wet: 70 }, { day: '2026-12-29', code: 1, high: 4, low: 1, wet: 5 }, { day: '2026-12-30', code: 61, high: 6, low: 2, wet: 40 }],
};

describe('questions about the weather and the news', () => {
  it('are understood without Claude', () => {
    const ask = (city: string | null, day: string, about: string) => [{ do: 'weather', ask: { city, day, ask: about } }];
    for (const text of ["What's the weather?", 'how is the weather today', "what's the weather like", "what's the weather like outside", 'weather', 'Hey Atlas, whats the weather right now', "what's the temperature", 'give me the forecast', "what's the temperature outside right now", "what's it like outside", 'tell me how the weather is']) expect(say(text), text).toEqual(ask(null, today, 'all'));
    for (const text of ["What's the weather tomorrow?", "what's the weather going to be like tomorrow", "how's tomorrow's weather", "what's the weather for tomorrow morning"]) expect(say(text), text).toEqual(ask(null, '2026-12-29', 'all'));
    for (const text of ["What's the weather in Paris?", "what's the weather like in Paris today", "what's the weather today in Paris"]) expect(say(text), text).toEqual(ask('Paris', today, 'all'));
    expect(say("what's the weather in New York on Friday")).toEqual(ask('New York', '2027-01-01', 'all'));
    for (const text of ['Will it rain tomorrow?', 'is it going to rain tomorrow', 'do I need an umbrella tomorrow?', 'should I take an umbrella tomorrow']) expect(say(text), text).toEqual(ask(null, '2026-12-29', 'wet'));
    for (const text of ['How cold is it?', 'is it cold outside', 'do I need a jacket today']) expect(say(text), text).toEqual(ask(null, today, 'cold'));
    expect(say("what's the weather this weekend")).toEqual(ask(null, '2027-01-02', 'all'));
    expect(say('give me the weather and the news')).toEqual([...ask(null, today, 'all'), { do: 'news' }]);
    expect(say('tell me the news and the weather')).toEqual([{ do: 'news' }, ...ask(null, today, 'all')]);
    expect(say('I live in Lisbon')).toEqual([{ do: 'city', name: 'Lisbon' }]);
    expect(say('I live in a small house')).toBeNull();
    for (const text of ["what's the news", "what's in the news", 'news', 'read me the headlines', "what's going on in the world", "what's the latest news today"]) expect(say(text), text).toEqual([{ do: 'news' }]);
    expect(say('My city is Lisbon')).toEqual([{ do: 'city', name: 'Lisbon' }]);
    expect(say('set my city to Paris, France')).toEqual([{ do: 'city', name: 'Paris, France' }]);
    for (const text of ["what's the news about my order", "what's the weather been like in my notes about Lima last year", 'is it going to work tomorrow', 'will it be ready tomorrow']) expect(say(text), text).toBeNull();
  });
});

describe('what is said about it', () => {
  it('is short, and for the ear', () => {
    expect(sayWeather(weather, { city: null, day: today, ask: 'all' }, today)).toBe("It's minus 2 degrees and cloudy, and feels like minus 7. Today it's snowy, between minus 6 and 1 degree, with a 70 percent chance of snow.");
    expect(sayWeather(weather, { city: 'lisbon', day: '2026-12-29', ask: 'all' }, today)).toBe("Tomorrow in Lisbon it's mostly clear, between 1 and 4 degrees.");
    expect(sayWeather(weather, { city: null, day: '2026-12-29', ask: 'wet' }, today)).toBe('Probably not. It should stay dry tomorrow.');
    expect(sayWeather(weather, { city: null, day: '2026-12-30', ask: 'wet' }, today)).toBe("Maybe. There's a 40 percent chance of rain on Wednesday.");
    expect(sayWeather(weather, { city: null, day: '2027-02-01', ask: 'all' }, today)).toContain('next seven days');
    expect(sayWeatherShort(weather, today)).toBe("Outside it's minus 2 degrees and cloudy, between minus 6 and 1 degree today. 70 percent chance of snow.");
    expect(sayWeatherShort(weather, '2027-02-01')).toBeNull();
  });

  it('names a story once, and takes turns', () => {
    const of = (from: string, ...titles: string[]) => titles.map((title) => ({ title, link: 'https://example.com', from }));
    const mixed = mixNews([of('A', 'Storm hits the northern coast', 'Team wins final'), of('B', 'Northern coast hit by storm - B News', 'New museum opens in Lima')]);
    expect(mixed.map(({ title }) => title)).toEqual(['Storm hits the northern coast', 'Team wins final', 'New museum opens in Lima']);
    expect(sayNews(of('B', 'Museum opens - B News', 'Second'))).toBe('In the news: Museum opens. Second.');
    expect(sayNews([])).toContain("can't reach the news");
  });
});

describe('the services', () => {
  beforeEach(forget);
  const asked: string[] = [];
  const answers = (table: Record<string, unknown>): Fetch => async (url) => {
    asked.push(url);
    const found = Object.entries(table).find(([part]) => url.includes(part));
    if (!found) return new Response('no', { status: 500 });
    return new Response(typeof found[1] === 'string' ? found[1] : JSON.stringify(found[1]));
  };
  const places = { results: [{ name: 'Paris', country_code: 'FR', country: 'France', admin1: 'Ile', latitude: 48.85, longitude: 2.35 }, { name: 'Paris', country_code: 'US', country: 'United States', admin1: 'Texas', latitude: 33.66, longitude: -95.55 }, { name: 'Broken' }] };
  const forecast = { current: { temperature_2m: 8.4, weather_code: 3 }, daily: { time: [today, 'x'], weather_code: [3, null], temperature_2m_max: [9, 1], temperature_2m_min: [2, 1], precipitation_probability_max: [null, 1] } };

  it('find a city, also by its country', async () => {
    const get = answers({ geocoding: places });
    expect(await findCity('Paris', get)).toEqual({ name: 'Paris', country: 'FR', lat: 48.85, lon: 2.35 });
    expect(await findCity('Paris, Texas', get)).toMatchObject({ country: 'US' });
    expect(await findCity('Paris, Peru', get)).toBeNull();
    expect(await findCity('Nowhere', answers({ geocoding: {} }))).toBeNull();
  });

  it('are asked once in a while, and again after a failure', async () => {
    asked.length = 0;
    const city = { name: 'Paris', country: 'US', lat: 33.66, lon: -95.55 };
    await expect(weatherIn(city, answers({}))).rejects.toThrow();
    const get = answers({ forecast });
    const [first] = await Promise.all([weatherIn(city, get), weatherIn(city, get)]);
    expect(first).toEqual({ city: 'Paris', unit: 'F', now: { degrees: 8.4, feels: 8.4, code: 3, wind: 0 }, days: [{ day: today, code: 3, high: 9, low: 2, wet: 0 }] });
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain('temperature_unit=fahrenheit');
  });

  it('read titles and links of a feed, and nothing that could do harm', async () => {
    const xml = `<rss><channel><title>Source</title><link>https://example.com</link>
      <item><title><![CDATA[Rain & "wind" <b>today</b>]]></title><link>https://example.com/1</link></item>
      <item><title>Ana&#39;s caf&#xe9; &amp; more</title><link><![CDATA[https://example.com/2]]></link></item>
      <item><title>Bad</title><link>javascript:alert(1)</link></item><item><title></title><link>https://example.com/3</link></item></channel></rss>`;
    expect(readFeed(xml, 'Source')).toEqual([{ title: 'Rain & "wind" today', link: 'https://example.com/1', from: 'Source' }, { title: "Ana's café & more", link: 'https://example.com/2', from: 'Source' }]);
    expect(readFeed('<feed><entry><title>One</title><link rel="a" href="https://example.com/a"/></entry></feed>', 'S')).toHaveLength(1);
    expect(await newsFrom(['cbc', 'npr'], answers({ cbc: xml }))).toHaveLength(2);
    forget();
    expect(await newsFrom(['cbc'], answers({ cbc: '<html></html>' }))).toEqual([]);
  });

  it('are left alone when nothing is switched on', async () => {
    asked.length = 0;
    expect(await outsideFor({ city: null, news: [] }, answers({}))).toEqual({ weather: null, news: [] });
    expect(asked).toEqual([]);
    expect(await outsideFor({ city: { name: 'Paris', country: 'FR', lat: 1, lon: 1 }, news: ['cbc'] }, answers({}))).toEqual({ weather: null, news: [] });
  });
});
