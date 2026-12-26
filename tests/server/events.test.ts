import { afterEach, expect, it } from 'vitest';
import { eventually, testServer, type TestServer } from '../helpers/server.ts';

let app: TestServer;
afterEach(() => app.close());

/** Opens the line that a page keeps open. Returns a function that hangs up. */
async function connect(): Promise<() => void> {
  const end = new AbortController();
  await fetch(`${app.url}/api/events`, { signal: end.signal });
  return () => end.abort();
}
const looking = (looking: unknown) => app.api('PUT', '/api/looking', { looking });

it('knows whether someone looks at Atlas', async () => {
  app = await testServer({});
  const { events } = app.ctx;
  // Without a page nobody can look.
  await looking(true);
  expect(events.watched).toBe(false);

  const hangUp = await connect();
  expect(events.watched).toBe(true);
  expect((await looking(false)).status).toBe(200);
  expect(events.watched).toBe(false);
  await looking(true);
  expect(events.watched).toBe(true);
  expect((await looking('yes')).status).toBe(400);

  hangUp();
  await eventually(() => expect(events.watched).toBe(false));
});
