import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { PluginInfo } from '../../shared/types.ts';
import { toDay } from '../../shared/dates.ts';
import { eventually, testServer, type TestServer } from '../helpers/server.ts';
import { start } from '../../server/main.ts';

let app: TestServer;
let config: string;
const before = process.env.ATLAS_CONFIG;
beforeAll(async () => {
  process.env.ATLAS_CONFIG = config = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-config-'));
});
afterEach(() => app?.close());
afterAll(async () => {
  process.env.ATLAS_CONFIG = before;
  await fs.rm(config, { recursive: true, force: true });
});

const HOME = '.atlas/plugins/clock';
const manifest = (change: object = {}): string => JSON.stringify({ id: 'clock', name: 'Clock', version: '1.0.0', may: ['write'], ...change });
const files = (change: object = {}): Record<string, string> => ({ [`${HOME}/manifest.json`]: manifest(change), [`${HOME}/main.js`]: 'export default () => {}', 'Sales/Acme.md': 'one' });

const find = async (id = 'clock'): Promise<PluginInfo> => (await app.api<PluginInfo[]>('GET', '/api/plugins')).body.find((plugin) => plugin.id === id)!;
const switchOn = async () => app.api('PUT', '/api/plugins/clock', { on: true, rev: (await find()).rev });
const status = async (path: string): Promise<number> => (await app.api('GET', path)).status;

describe('consent', () => {
  it('starts with everything off, whatever the vault says', async () => {
    app = await testServer({ ...files(), '.atlas/settings.json': '{"plugins":{"enabled":["clock"]}}' });
    expect(await find()).toMatchObject({ name: 'Clock', enabled: false, changed: false, may: ['read', 'write'] });
    expect(await status('/api/plugins/clock/code')).toBe(404);
    expect(await status('/api/plugins/clock/data')).toBe(404);
  });

  it('is kept outside the vault, for this folder only', async () => {
    app = await testServer(files());
    expect((await switchOn()).status).toBe(200);
    expect((await app.api('GET', '/api/plugins/clock/code')).body.code).toBe('export default () => {}');

    const again = await start({ vaultDir: app.dir, log: () => {} });
    expect(again.ctx.plugins.list()[0]!.enabled).toBe(true);
    await again.close();

    const copy = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-copy-'));
    await fs.cp(app.dir, copy, { recursive: true });
    const elsewhere = await start({ vaultDir: copy, log: () => {} });
    expect(elsewhere.ctx.plugins.list()[0]!.enabled).toBe(false);
    await elsewhere.close();
    await fs.rm(copy, { recursive: true });
  });

  it('is a no when its file is broken or belongs to another folder', async () => {
    app = await testServer(files());
    await switchOn();
    const folder = nodePath.join(config, 'plugins');
    const names = await fs.readdir(folder);
    const saved = await Promise.all(names.map(async (name) => ({ file: nodePath.join(folder, name), text: await fs.readFile(nodePath.join(folder, name), 'utf8') })));
    const { file, text } = saved.find((one) => JSON.parse(one.text).vault === app.ctx.vault.root)!;
    for (const [content, enabled] of [['{ broken', false], [text.replace(JSON.stringify(app.ctx.vault.root), '"/elsewhere"'), false], [text, true]] as const) {
      await fs.writeFile(file, content);
      const again = await start({ vaultDir: app.dir, log: () => {} });
      expect(again.ctx.plugins.list()[0]!.enabled, content).toBe(enabled);
      await again.close();
    }
  });

  it.each([
    ['main.js', 'export default () => { evil }'],
    ['manifest.json', manifest({ name: 'Clock 2' })],
  ])('ends when %s changes, and a new yes is needed', async (file, text) => {
    app = await testServer(files());
    await switchOn();
    await app.write(`${HOME}/${file}`, text);
    // Without asking for the list: the server notices by itself.
    await eventually(() => expect(app.ctx.plugins.list()[0]).toMatchObject({ enabled: false, changed: true }));
    expect(await status('/api/plugins/clock/code')).toBe(404);
    await switchOn();
    expect((await find()).enabled).toBe(true);
  });

  it('counts only for the files the founder was asked about', async () => {
    app = await testServer(files());
    const { rev } = await find();
    await app.write(`${HOME}/main.js`, 'other');
    expect((await app.api('PUT', '/api/plugins/clock', { on: true, rev })).status).toBe(409);
    expect((await app.api('PUT', '/api/plugins/clock', { on: true })).status).toBe(400);
    expect((await find()).enabled).toBe(false);
  });

  it('does not count for a broken plugin, and ends when it is switched off', async () => {
    app = await testServer({ ...files({ version: 'x' }), '.atlas/plugins/empty/readme.txt': '' });
    expect((await switchOn()).status).toBe(400);
    expect((await find('empty')).problem).toContain('manifest.json');
    await app.write(`${HOME}/manifest.json`, manifest());
    await switchOn();
    await app.api('PUT', '/api/plugins/clock', { on: false });
    expect(await find()).toMatchObject({ enabled: false, changed: false });
    expect(await status('/api/plugins/clock/code')).toBe(404);
  });
});

describe('what is served', () => {
  it('hands out code as data, and nothing else from the folder', async () => {
    app = await testServer(files());
    await switchOn();
    const answer = await fetch(`${app.url}/api/plugins/clock/code`);
    expect(answer.headers.get('content-type')).toContain('application/json');
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff');
    for (const path of ['clock/main.js', 'clock/manifest.json', 'clock/data.json', 'Clock/code', '..%2Fplugins%2Fclock/code', 'clock%2F..%2Fclock/code', 'clock%00/code', '.%2E/code']) {
      expect([400, 404, 405], path).toContain(await status(`/api/plugins/${path}`));
    }
  });

  it('gives the sandbox its own strict policy', async () => {
    app = await testServer();
    const policy = (await fetch(`${app.url}/api/plugins/frame`)).headers.get('content-security-policy')!;
    for (const rule of ["default-src 'none'", "connect-src 'none'", 'sandbox allow-scripts', "frame-ancestors 'self'"]) expect(policy).toContain(rule);
    expect(policy).not.toMatch(/unsafe|https?:|allow-same-origin/);
  });
});

describe('links in a vault from somebody else', () => {
  let outside: string;
  beforeAll(async () => {
    outside = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-outside-'));
    for (const [name, text] of Object.entries({ 'manifest.json': manifest(), 'main.js': 'private', 'data.json': '{"password":"private"}' })) await fs.writeFile(nodePath.join(outside, name), text);
  });
  afterAll(() => fs.rm(outside, { recursive: true, force: true }));
  const plant = (from: string, at: string): Promise<void> => fs.symlink(from, nodePath.join(app.dir, ...at.split('/')));

  it('does not read a linked folder', async () => {
    app = await testServer({ '.atlas/plugins/other/x': '' });
    await plant(outside, '.atlas/plugins/clock');
    expect(await find()).toMatchObject({ enabled: false, problem: expect.stringContaining('link') });
    expect((await switchOn()).status).toBe(400);
  });

  it('does not read a linked file', async () => {
    app = await testServer({ [`${HOME}/manifest.json`]: manifest() });
    await plant(nodePath.join(outside, 'main.js'), `${HOME}/main.js`);
    expect((await find()).problem).toContain('main.js must be a real file');
    expect((await switchOn()).status).toBe(400);
  });

  it('does not read or write through a linked data.json', async () => {
    app = await testServer(files());
    await switchOn();
    await plant(nodePath.join(outside, 'data.json'), `${HOME}/data.json`);
    expect(await status('/api/plugins/clock/data')).toBe(403);
    expect((await app.api('PUT', '/api/plugins/clock/data', { key: 'a', value: 1 })).status).toBe(403);
    expect(await fs.readFile(nodePath.join(outside, 'data.json'), 'utf8')).toContain('private');
  });

  it('does not put copies through a linked folder', async () => {
    app = await testServer({ ...files(), '.atlas/before-plugins/x': '' });
    await switchOn();
    await plant(outside, `.atlas/before-plugins/${toDay(new Date())}`);
    const { rev } = app.ctx.notebook.peek('Sales/Acme.md')!.meta;
    expect((await app.api('POST', '/api/plugins/clock/save', { path: 'Sales/Acme.md', content: 'two', rev })).status).toBe(403);
    expect(await app.read('Sales/Acme.md')).toBe('one');
    expect((await fs.readdir(outside)).sort()).toEqual(['data.json', 'main.js', 'manifest.json']);
  });

  it('does not bring a link back from the trash', async () => {
    app = await testServer({ '.atlas/trash/1-0123abcd/from.json': '{"path":".atlas/plugins/clock"}' });
    await plant(outside, '.atlas/trash/1-0123abcd/clock');
    expect((await app.api('POST', '/api/plugins/restore', { ticket: '1-0123abcd' })).status).toBe(403);
    expect(await find()).toBeUndefined();
  });
});

describe('what a plugin keeps and changes', () => {
  it('keeps small values and says when they are too large', async () => {
    app = await testServer(files());
    await switchOn();
    const keep = (key: unknown, value?: unknown) => app.api('PUT', '/api/plugins/clock/data', { key, value });
    await Promise.all([keep('a', 1), keep('b', { c: [2] }), keep('__proto__', 'x')]);
    expect(Object.entries((await app.api('GET', '/api/plugins/clock/data')).body).sort()).toEqual([['__proto__', 'x'], ['a', 1], ['b', { c: [2] }]]);
    await keep('a');
    expect((await app.api('GET', '/api/plugins/clock/data')).body).not.toHaveProperty('a');
    expect((await keep('big', 'x'.repeat(101 * 1024))).status).toBe(413);
    expect((await keep(5, 1)).status).toBe(400);
    expect((await find()).enabled).toBe(true);
  });

  it('puts the first version of the day aside before it saves', async () => {
    app = await testServer(files());
    await switchOn();
    const rev = () => app.ctx.notebook.peek('Sales/Acme.md')!.meta.rev;
    const save = (content: string, from = rev(), path = 'Sales/Acme.md') => app.api('POST', '/api/plugins/clock/save', { path, content, rev: from });
    const first = rev();
    expect((await save('two')).status).toBe(200);
    expect((await save('')).status).toBe(200);
    expect(await app.read('Sales/Acme.md')).toBe('');
    expect(await app.read(`.atlas/before-plugins/${toDay(new Date())}/Sales/Acme.md`)).toBe('one');
    expect((await save('late', first)).status).toBe(409);
    expect([400, 404]).toContain((await save('x', first, `${HOME}/main.js`)).status);
    expect([400, 404]).toContain((await save('x', first, '../x.md')).status);
    expect((await save('x', first, 'New.md')).status).toBe(404);
  });

  it('does not save without the right, or when it is off', async () => {
    app = await testServer(files({ may: ['read'] }));
    const save = () => app.api('POST', '/api/plugins/clock/save', { path: 'Sales/Acme.md', content: 'x', rev: 'x' });
    expect((await save()).status).toBe(404);
    await switchOn();
    expect((await save()).status).toBe(403);
  });
});

describe('adding and removing', () => {
  it('copies an example, still off, and only once', async () => {
    app = await testServer();
    const { examples } = (await app.api('GET', '/api/plugins/setup')).body;
    expect(examples.length).toBeGreaterThan(1);
    const { id } = examples[0];
    expect((await app.api<PluginInfo[]>('POST', '/api/plugins', { example: id })).body[0]).toMatchObject({ id, enabled: false, problem: null });
    expect((await app.api('POST', '/api/plugins', { example: id })).status).toBe(409);
    expect((await app.api('POST', '/api/plugins', { example: '../demo' })).status).toBe(409);
    expect((await app.api('GET', '/api/plugins/setup')).body.examples).toHaveLength(examples.length - 1);
  });

  it('moves a plugin to the trash and back, switched off', async () => {
    app = await testServer(files());
    await switchOn();
    const { ticket } = (await app.api('DELETE', '/api/plugins/clock')).body;
    expect(await find()).toBeUndefined();
    expect((await app.api<PluginInfo[]>('POST', '/api/plugins/restore', { ticket })).body[0]).toMatchObject({ id: 'clock', enabled: false });
    expect(await app.read(`${HOME}/main.js`)).toContain('export default');
    expect((await app.api('POST', '/api/plugins/restore', { ticket: '../x' })).status).toBe(400);
  });
});
