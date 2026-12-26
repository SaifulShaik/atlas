import * as fs from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import type { NoteMeta } from '../../shared/types.ts';
import { testServer, type TestServer } from '../helpers/server.ts';

let app: TestServer;
afterEach(() => app?.close());

describe('importing', () => {
  it('adds many notes at once, keeps their age and overwrites nothing', async () => {
    app = await testServer({ 'Inbox/Plan.md': 'mine' });
    const march = Date.UTC(2024, 2, 1);
    const { body } = await app.api<NoteMeta[]>('POST', '/api/import', { notes: [{ path: 'Inbox/plan.md', content: 'old one', modified: march }, { path: 'Inbox/Old/Idea.md', content: '#x' }] });
    expect(body.map((note) => note.path)).toEqual(['Inbox/plan 2.md', 'Inbox/Old/Idea.md']);
    expect(body[0]!.created).toBe(march);
    expect(body[1]!.tags).toEqual(['x']);
    expect(await app.read('Inbox/Plan.md')).toBe('mine');
    expect(await app.read('Inbox/plan 2.md')).toBe('old one');
  });

  it('checks every path before it writes anything', async () => {
    app = await testServer({});
    expect((await app.api('POST', '/api/import', { notes: [{ path: 'Inbox/Fine.md', content: '' }, { path: '../Out.md', content: '' }] })).status).toBe(400);
    expect((await app.api('POST', '/api/import', { notes: 'x' })).status).toBe(400);
    expect(app.ctx.notebook.size).toBe(0);
  });

  it('takes an import back, with its files', async () => {
    app = await testServer({ 'Inbox/A.md': 'a', 'Files/a.png': 'x', 'CLAUDE.txt': 'x' });
    expect((await app.api('POST', '/api/trash', { paths: ['Inbox/A.md', 'Files/a.png', 'Inbox/Gone.md'] })).status).toBe(200);
    expect(app.ctx.notebook.size).toBe(0);
    expect(await fs.readdir(`${app.dir}/Files`)).toEqual([]);
    expect(await fs.readdir(app.ctx.vault.appPath('trash'))).toHaveLength(2);
    expect((await app.api('POST', '/api/trash', { paths: ['CLAUDE.txt'] })).status).toBe(400);
  });
});

it('remembers loose ends that were left, in the vault', async () => {
  app = await testServer({});
  expect((await app.api('GET', '/api/tidy')).body).toEqual({ left: [] });
  await Promise.all([app.api('POST', '/api/tidy', { add: ['a', 'b'] }), app.api('POST', '/api/tidy', { add: ['c'] })]);
  expect((await app.api('POST', '/api/tidy', { remove: ['a'] })).body.left.sort()).toEqual(['b', 'c']);
  await fs.writeFile(app.ctx.vault.appPath('tidy.json'), 'broken');
  expect((await app.api('GET', '/api/tidy')).body).toEqual({ left: [] });
});
