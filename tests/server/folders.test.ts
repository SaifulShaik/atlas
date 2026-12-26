import { afterEach, expect, it } from 'vitest';
import type { Bootstrap } from '../../shared/types.ts';
import { testServer, type TestServer } from '../helpers/server.ts';

let app: TestServer;
afterEach(() => app?.close());

const folders = async (): Promise<string[]> => (await app.api<Bootstrap>('GET', '/api/vault')).body.folders;

it('removes an empty folder and nothing else', async () => {
  app = await testServer({ 'Sales/Deals/Acme.md': 'x', 'Files/plan.pdf': 'x' });
  await app.api('POST', '/api/folders', { path: 'Sales/Old' });
  await app.write('Sales/Old/.DS_Store', '');
  expect((await app.api('DELETE', '/api/folders/Sales/Old')).status).toBe(200);
  expect(await folders()).toEqual(['Files', 'Sales', 'Sales/Deals']);

  const full = await app.api('DELETE', '/api/folders/Files');
  expect(full.status).toBe(409);
  expect(full.body.error.message).toBe('"Files" still holds "plan.pdf". Move them first.');
  expect((await app.api('DELETE', '/api/folders/Sales')).status).toBe(409);
  expect(await app.read('Sales/Deals/Acme.md')).toBe('x');
});

it('refuses folders that are missing, hidden or outside', async () => {
  app = await testServer({ 'A.md': '' });
  expect((await app.api('DELETE', '/api/folders/Nope')).status).toBe(404);
  expect((await app.api('DELETE', '/api/folders/.atlas')).status).toBe(400);
  expect((await app.api('DELETE', '/api/folders/..%2F..')).status).toBe(400);
});
