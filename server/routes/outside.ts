import { FEEDS } from '../../shared/outside.ts';
import { badRequest, readJson, type Router } from '../http.ts';
import { findCity, newsFrom, outsideFor, weatherIn } from '../world/outside.ts';

const UNREACHED = 'The weather could not be reached. Check your internet connection and try again.';
const wanted = (value: unknown): string => {
  const name = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > 60) throw badRequest('Name a city.');
  return name;
};

/** Weather and news. Nothing is asked for before somebody has switched it on or asked a question about it. */
export default (router: Router): Router =>
  router
    .get('/api/outside', (_req, _res, { settings }) => outsideFor(settings.value.talk))
    /** Of the city of the person, or of the one that is named. `found` is false when there is no such city. */
    .post('/api/outside/weather', async (req, _res, { settings }) => {
      const { city } = await readJson<{ city?: unknown }>(req.raw);
      try {
        const place = city === undefined || city === null ? settings.value.talk.city : await findCity(wanted(city));
        return { found: !!place, weather: place && (await weatherIn(place)) };
      } catch (error) {
        if (error instanceof Error && 'status' in error) throw error;
        throw badRequest(UNREACHED);
      }
    })
    .post('/api/outside/city', async (req) => {
      const { name } = await readJson<{ name?: unknown }>(req.raw);
      const city = wanted(name);
      return { city: await findCity(city).catch(() => Promise.reject(badRequest(UNREACHED))) };
    })
    .post('/api/outside/news', (_req, _res, { settings }) => newsFrom(settings.value.talk.news.length ? settings.value.talk.news : [FEEDS[0].id]));
