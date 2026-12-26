import { afterEach, expect, it } from 'vitest';
import type { SearchResult } from '../../shared/types.ts';
import { testServer, type TestServer } from '../helpers/server.ts';

let app: TestServer;
afterEach(() => app?.close());

const search = async (query: string): Promise<SearchResult> => (await app.api<SearchResult>('GET', `/api/search?${query}`)).body;

it('finds notes and follows changes', async () => {
  app = await testServer({ 'Sales/Acme.md': '# Acme\n\nWants the yearly plan.', 'Strategy/Pricing.md': 'Yearly and monthly.' });
  const found = await search('q=yearly%20plan');
  expect(found).toMatchObject({ query: 'yearly plan', total: 1 });
  expect(found.hits[0]).toMatchObject({ path: 'Sales/Acme.md', title: 'Acme', area: 'sales', snippets: [{ line: 3, text: 'Wants the yearly plan.', ranges: [[10, 16], [17, 21]] }] });

  expect((await search('q=is:orphan')).total).toBe(2);
  await app.api('POST', '/api/notes', { path: 'Strategy/Plan.md', content: 'A yearly plan for [[Pricing]]' });
  expect((await search('q=yearly%20plan')).total).toBe(2);
  expect((await search('q=is:orphan')).hits.map((hit) => hit.title)).toEqual(['Acme']);
});

it('answers odd requests with an empty result', async () => {
  app = await testServer({ 'A.md': 'x' });
  expect(await search('')).toEqual({ query: '', total: 0, hits: [] });
  expect((await search('q=x&limit=nope')).total).toBe(1);
  expect((await search('q=x&limit=-4')).hits).toHaveLength(1);
});
