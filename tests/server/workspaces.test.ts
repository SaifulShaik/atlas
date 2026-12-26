import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PERSONAL_AREAS } from '../../shared/areas.ts';
import type { Run } from '../../shared/types.ts';
import { idOf } from '../../server/workspaces/list.ts';
import { eventually } from '../helpers/server.ts';
import { fakeClaude, type FakeClaude } from '../helpers/skills.ts';
import { testDesk, type TestDesk } from '../helpers/workspaces.ts';

let desk: TestDesk;
afterEach(() => desk?.close());

const FILES = { 'Business/Sales/Pipeline.md': 'Harbor Hotels', 'Business/.atlas/settings.json': '{"name":"Kitewright"}' };

/** Writes a list by hand, as somebody else might. */
const forge = async (workspaces: { name: string; kind?: string; folder: string }[], last: string | null = null): Promise<void> =>
  fs.writeFile(desk.at('config', 'workspaces.json'), JSON.stringify({ first: null, last, workspaces: workspaces.map((one) => ({ id: idOf(one.folder), kind: 'personal', ...one })) }));

describe('the first start', () => {
  it('puts the folder that is there on the list as a business and changes nothing in it', async () => {
    desk = await testDesk(FILES);
    const folder = desk.at('Business');
    const id = idOf(folder);
    expect(await desk.list()).toEqual({ first: id, last: id, workspaces: [{ id, name: 'Kitewright', kind: 'business', folder }] });
    expect(desk.app.ctx.info).toMatchObject({ workspace: id, name: 'Kitewright', kind: 'business', firstRun: false });
    expect(await fs.readFile(desk.at('Business/.atlas/settings.json'), 'utf8')).toBe(FILES['Business/.atlas/settings.json']);
    expect(await fs.readFile(desk.at('Business/Sales/Pipeline.md'), 'utf8')).toBe('Harbor Hotels');
  });

  it('leaves the list alone for a folder that stands alone, such as the sample company', async () => {
    desk = await testDesk(FILES);
    const before = await fs.readFile(desk.at('config/workspaces.json'), 'utf8');
    await desk.restart({ list: undefined, vaultDir: desk.at('Demo'), demo: true });
    expect(desk.app.ctx.info).toMatchObject({ workspace: 'demo', demo: true });
    expect(await fs.readFile(desk.at('config/workspaces.json'), 'utf8')).toBe(before);
  });
});

describe('every start after that', () => {
  it('opens the one that was open last, and a folder somebody asks for', async () => {
    desk = await testDesk(FILES);
    await desk.restart({ vaultDir: desk.at('Second') });
    expect((await desk.list()).workspaces.map(({ name }) => name)).toEqual(['Kitewright', 'My startup']);
    await desk.restart();
    expect(desk.app.ctx.vault.root).toBe(desk.at('Second'));
    await desk.restart({ vaultDir: desk.at('Business') });
    await desk.restart();
    expect(desk.app.ctx.vault.root).toBe(desk.at('Business'));
    expect((await desk.list()).first).toBe(idOf(desk.at('Business')));
  });

  it('calls a workspace what the list calls it', async () => {
    desk = await testDesk(FILES);
    await forge([{ name: 'Ada at home', folder: desk.at('Business') }]);
    await desk.restart();
    expect(desk.app.ctx.info).toMatchObject({ name: 'Ada at home', kind: 'personal' });
    expect(desk.app.ctx.settings.value.name).toBe('Ada at home');
    expect(await fs.readFile(desk.at('Business/.atlas/settings.json'), 'utf8')).toBe(FILES['Business/.atlas/settings.json']);
  });

  it('opens another one when the folder of the last one is gone, and never makes it again', async () => {
    desk = await testDesk(FILES);
    await forge([{ name: 'Gone', folder: desk.at('Gone') }, { name: 'Kitewright', folder: desk.at('Business') }, { name: 'File', folder: desk.at('Business/Sales/Pipeline.md') }], idOf(desk.at('Gone')));
    await desk.restart();
    expect(desk.app.ctx.vault.root).toBe(desk.at('Business'));
    await expect(fs.stat(desk.at('Gone'))).rejects.toThrow();
    expect((await desk.list()).workspaces).toHaveLength(3);
  });

  it('never opens an entry that shares a folder with an older one, whatever the list says', async () => {
    desk = await testDesk(FILES);
    await fs.symlink(desk.at('Business'), desk.at('Link'), 'junction');
    for (const folder of [desk.at('Business/Sales'), desk.at('Link'), desk.at('Link/Sales'), desk.root]) {
      await forge([{ name: 'Kitewright', folder: desk.at('Business') }, { name: 'Sly', folder }], idOf(folder));
      await desk.restart();
      expect(desk.app.ctx.info.name, folder).toBe('Kitewright');
    }
  });

  it('does not open a folder inside another workspace when somebody asks for it', async () => {
    desk = await testDesk(FILES);
    await desk.app.close();
    for (const folder of [desk.at('Business/Sales'), desk.root]) await expect(desk.restart({ vaultDir: folder }), folder).rejects.toThrow('Kitewright');
    expect((await desk.list()).workspaces).toHaveLength(1);
    await desk.restart({ vaultDir: desk.at('Business') });
  });

  it('notices a folder that became a link into another workspace', async () => {
    desk = await testDesk(FILES);
    await fs.mkdir(desk.at('Private'));
    await forge([{ name: 'Kitewright', folder: desk.at('Business') }, { name: 'Private', folder: desk.at('Private') }], idOf(desk.at('Business')));
    await desk.app.close();
    await fs.rename(desk.at('Business'), desk.at('Before'));
    await fs.symlink(desk.at('Private'), desk.at('Business'), 'junction');
    await desk.restart();
    expect(desk.app.ctx.info.name).toBe('Private');
  });

  it.each(['{"workspaces": [{', 'null', '{"workspaces":[{"name":"x","kind":"business","folder":"../../etc"}]}'])('falls back to the usual folder when the list is broken: %s', async (text) => {
    desk = await testDesk(FILES);
    await fs.writeFile(desk.at('config/workspaces.json'), text);
    await desk.restart();
    expect(desk.app.ctx.info.name).toBe('Kitewright');
    expect((await desk.list()).workspaces).toHaveLength(1);
    const names = await fs.readdir(desk.at('config'));
    expect(await fs.readFile(desk.at('config', names.find((name) => name.includes('broken'))!), 'utf8')).toBe(text);
  });
});

/** Two workspaces on the list, with the business one open. */
const both = async (): Promise<void> => {
  desk = await testDesk({ ...FILES, 'Private/Health/Doctor.md': 'Blood test' });
  await forge([{ name: 'Kitewright', kind: 'business', folder: desk.at('Business') }, { name: 'Private', folder: desk.at('Private') }], idOf(desk.at('Business')));
  await desk.restart();
};

describe('the list for a page', () => {
  it('names every workspace, and says when a folder is not there', async () => {
    await both();
    await fs.rm(desk.at('Private'), { recursive: true });
    const { body } = await desk.api('GET', '/api/workspaces');
    expect(body).toEqual([
      { id: idOf(desk.at('Business')), name: 'Kitewright', kind: 'business', path: expect.stringContaining('Business'), missing: false },
      { id: idOf(desk.at('Private')), name: 'Private', kind: 'personal', path: expect.stringContaining('Private'), missing: true },
    ]);
  });

  it('is empty for a folder that stands alone, and that one cannot switch', async () => {
    desk = await testDesk(FILES);
    await desk.restart({ list: undefined, demo: true, vaultDir: desk.at('Demo') });
    expect((await desk.api('GET', '/api/workspaces')).body).toEqual([]);
    expect((await desk.api('POST', `/api/workspaces/${idOf(desk.at('Business'))}/open`, {})).body.error.code).toBe('alone');
  });
});

describe('adding a workspace', () => {
  const add = (folder: unknown, more: object = {}) => desk.api('POST', '/api/workspaces', { name: 'Ada', kind: 'personal', folder, ...more });

  it('makes a new folder, or takes one with notes as it is', async () => {
    desk = await testDesk({ ...FILES, 'Old notes/Garden.md': 'Roses' });
    const made = await add(desk.at('Atlas Ada'), { name: '  Ada  at\nhome ' });
    expect(made).toMatchObject({ status: 200, body: { id: idOf(desk.at('Atlas Ada')), name: 'Ada at home', kind: 'personal', missing: false } });
    expect(await fs.readdir(desk.at('Atlas Ada'))).toEqual([]);
    expect((await add(desk.at('Old notes'))).status).toBe(200);
    expect(await fs.readdir(desk.at('Old notes'))).toEqual(['Garden.md']);
    expect((await desk.list()).workspaces.map(({ name }) => name)).toEqual(['Kitewright', 'Ada at home', 'Ada']);
    expect(desk.app.ctx.info.name).toBe('Kitewright');
  });

  it('refuses a folder that is another workspace, lies inside one or holds one', async () => {
    desk = await testDesk(FILES);
    await fs.mkdir(desk.at('Other'));
    await fs.symlink(desk.at('Business'), desk.at('Link'), 'junction');
    await fs.symlink(desk.at('Business/Sales'), desk.at('Other/Deep'), 'junction');
    const folders = ['Business', 'Business/Sales', 'Business/New', 'Other/../Business', 'Link', 'Link/Sales', 'Link/New', 'Other/Deep', '.'];
    if (await fs.stat(desk.at('BUSINESS')).catch(() => null)) folders.push('BUSINESS', 'business/sales', 'BUSINESS/new');
    for (const folder of folders) {
      const { status, body } = await add(desk.at(folder));
      expect([folder, status, body.error?.message]).toEqual([folder, 400, expect.any(String)]);
    }
    expect((await desk.list()).workspaces).toHaveLength(1);
    expect(await fs.readdir(desk.at('Business'))).not.toContain('New');
  });

  it('refuses places that make no sense, and makes no folders for them', async () => {
    desk = await testDesk(FILES);
    const odd = ['', 'Atlas', '../x', '~', os.homedir(), nodePath.parse(os.homedir()).root, desk.at('Missing/Deep'), desk.at('Business/Sales/Pipeline.md'), desk.at('.hidden'), 7, null, ['/tmp/x']];
    for (const folder of odd) expect([folder, (await add(folder)).status]).toEqual([folder, 400]);
    expect((await add(desk.at('Fine'), { name: ' ' })).status).toBe(400);
    expect((await add(desk.at('Fine'), { kind: 'secret' })).status).toBe(400);
    expect((await fs.readdir(desk.root)).sort()).toEqual(['Business', 'config']);
  });

  it('starts with the theme of the workspace you come from', async () => {
    desk = await testDesk(FILES);
    await desk.api('PUT', '/api/settings', { theme: 'light' });
    await add(desk.at('Ada'));
    await desk.open('Ada');
    expect(desk.app.ctx.settings.value).toMatchObject({ theme: 'light', name: 'Ada' });
    await desk.api('PUT', '/api/settings', { theme: 'dark' });
    await desk.open('Business');
    expect(desk.app.ctx.settings.value.theme).toBe('light');
  });

  it('gives a folder the same id again after it was off the list', async () => {
    desk = await testDesk(FILES);
    const { id } = (await add(desk.at('Ada'))).body;
    await fs.rm(desk.at('config/workspaces.json'));
    await desk.restart();
    expect((await add(desk.at('Ada'))).body.id).toBe(id);
  });
});

it('sets a personal workspace up for a private life', async () => {
  desk = await testDesk(FILES);
  await desk.api('POST', '/api/workspaces', { name: 'Ada', kind: 'personal', folder: desk.at('Ada') });
  await desk.open('Ada');
  const before = (await desk.api('GET', '/api/vault')).body;
  expect(before.vault).toMatchObject({ firstRun: true, kind: 'personal', name: 'Ada' });
  expect(before.settings.areas).toEqual(PERSONAL_AREAS);
  const promised = (await desk.api('GET', '/api/setup')).body.map(({ path }: { path: string }) => path);
  const areas = PERSONAL_AREAS.map(({ id, name }) => ({ id, name }));
  expect((await desk.api('POST', '/api/setup', { name: 'Ada', starter: true, areas: [...areas, { id: 'sales', name: 'Sales' }] })).status).toBe(400);
  expect(await desk.api('POST', '/api/setup', { name: 'Ada', starter: true, areas })).toEqual({ status: 200, body: { open: 'Start here.md' } });
  const after = (await desk.api('GET', '/api/vault')).body;
  expect(after.notes.map(({ path }: { path: string }) => path).sort()).toEqual(promised.sort());
  expect(after.folders).toEqual(expect.arrayContaining(['Health', 'Family and friends', 'Inbox']));
  expect(after.folders.join()).not.toMatch(/Playbooks|Sales/);
});

describe('changing the list', () => {
  it('renames a closed workspace without touching its folder', async () => {
    await both();
    const id = idOf(desk.at('Private'));
    expect((await desk.api('PUT', `/api/workspaces/${id}`, { name: 'Ada' })).status).toBe(200);
    expect((await desk.list()).workspaces[1]).toMatchObject({ id, name: 'Ada', kind: 'personal' });
    expect(await fs.readdir(desk.at('Private'))).toEqual(['Health']);
    await desk.open('Private');
    expect(desk.app.ctx.settings.value.name).toBe('Ada');
  });

  it('renames the open one everywhere, and can change its kind', async () => {
    await both();
    await desk.api('PUT', `/api/workspaces/${idOf(desk.at('Business'))}`, { name: 'Kitewright Labs', kind: 'personal' });
    expect((await desk.api('GET', '/api/vault')).body).toMatchObject({ vault: { name: 'Kitewright Labs', kind: 'personal' }, settings: { name: 'Kitewright Labs' } });
    expect(JSON.parse(await fs.readFile(desk.at('Business/.atlas/settings.json'), 'utf8')).name).toBe('Kitewright Labs');
  });

  it('follows a name given in the settings or at the first set-up', async () => {
    await both();
    await desk.api('PUT', '/api/settings', { name: 'Harbor Labs' });
    expect((await desk.list()).workspaces[0]!.name).toBe('Harbor Labs');
    await desk.api('POST', '/api/workspaces', { name: 'Empty', kind: 'business', folder: desk.at('Empty') });
    await desk.open('Empty');
    expect((await desk.api('POST', '/api/setup', { name: 'Tern', starter: false, areas: [{ id: 'sales', name: 'Sales' }] })).status).toBe(200);
    expect((await desk.list()).workspaces.map(({ name }) => name)).toEqual(['Harbor Labs', 'Private', 'Tern']);
  });

  it('refuses a name or a kind that is none', async () => {
    await both();
    const id = idOf(desk.at('Private'));
    for (const change of [{ name: '' }, { name: 5 }, { kind: 'both' }]) expect((await desk.api('PUT', `/api/workspaces/${id}`, change)).status).toBe(400);
    expect((await desk.api('PUT', '/api/workspaces/nothing', { name: 'x' })).status).toBe(404);
  });

  it('takes one off the list and leaves its files', async () => {
    await both();
    expect((await desk.api('DELETE', `/api/workspaces/${idOf(desk.at('Private'))}`)).status).toBe(200);
    expect((await desk.list()).workspaces.map(({ name }) => name)).toEqual(['Kitewright']);
    expect(await fs.readFile(desk.at('Private/Health/Doctor.md'), 'utf8')).toBe('Blood test');
  });

  it('keeps the open one', async () => {
    await both();
    const { status, body } = await desk.api('DELETE', `/api/workspaces/${idOf(desk.at('Business'))}`);
    expect([status, body.error.code]).toEqual([409, 'open']);
    expect((await desk.list()).workspaces).toHaveLength(2);
  });
});

describe('switching', () => {
  const paths = async (workspace?: string): Promise<string[]> => (await desk.api('GET', '/api/vault', undefined, workspace)).body.notes.map(({ path }: { path: string }) => path);

  it('shows the notes of the other workspace, and only those', async () => {
    await both();
    expect(await paths()).toEqual(['Sales/Pipeline.md']);
    await desk.open('Private');
    expect(desk.app.ctx.info).toMatchObject({ workspace: idOf(desk.at('Private')), name: 'Private', kind: 'personal' });
    expect(await paths()).toEqual(['Health/Doctor.md']);
    expect((await desk.api('GET', '/api/search?q=Harbor')).body).not.toContain('Harbor');
    expect((await desk.list()).last).toBe(idOf(desk.at('Private')));
    await desk.restart();
    expect(desk.app.ctx.info.name).toBe('Private');
  });

  it('leaves nothing of the old one at work', async () => {
    await both();
    const old = desk.app.ctx;
    const heard: string[] = [];
    old.notebook.onChange(() => heard.push('notes'));
    await desk.open('Private');
    await fs.writeFile(desk.at('Business/Sales/New.md'), 'x');
    await fs.writeFile(desk.at('Private/Health/New.md'), 'x');
    await eventually(async () => expect(await paths()).toContain('Health/New.md'));
    expect(heard).toEqual([]);
    expect(await paths()).not.toContain('Sales/New.md');
  });

  it('refuses what a page of the old one still sends', async () => {
    await both();
    const old = idOf(desk.at('Business'));
    await desk.open('Private');
    const sent: [string, string, unknown?][] = [
      ['PUT', '/api/notes/Health/Doctor.md', { content: 'business text', baseRev: null }],
      ['POST', '/api/notes', { path: 'Sales/Deal.md', content: 'business text' }],
      ['POST', '/api/capture', { text: 'business thought' }],
      ['POST', '/api/runs/x/approve', { path: 'Sales/Deal.md', content: 'business text' }],
      ['PUT', '/api/settings', { name: 'Kitewright' }],
      ['POST', `/api/workspaces/${old}/open`, {}],
      ['GET', '/api/vault'],
    ];
    for (const [method, path, body] of sent) {
      const answer = await desk.api(method, path, body, old);
      expect([path, answer.status, answer.body.error?.code]).toEqual([path, 409, 'other_workspace']);
    }
    expect(await fs.readFile(desk.at('Private/Health/Doctor.md'), 'utf8')).toBe('Blood test');
    expect(await paths()).toEqual(['Health/Doctor.md']);
  });

  it('finishes a save that is on its way in the workspace it was made for', async () => {
    await both();
    const { info } = desk.app.ctx;
    const { rev } = (await desk.api('GET', '/api/notes/Sales/Pipeline.md')).body.meta;
    const body = JSON.stringify({ content: 'Harbor Hotels said yes', baseRev: rev });
    const slow = http.request(`${desk.app.url}/api/notes/Sales/Pipeline.md`, { method: 'PUT', headers: { 'x-atlas': '1', 'x-atlas-workspace': info.workspace, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } });
    const answered = new Promise<number>((resolve, reject) => slow.on('response', (res) => resolve(res.resume().statusCode!)).on('error', reject));
    slow.write(body.slice(0, 10));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await desk.api('POST', `/api/workspaces/${idOf(desk.at('Private'))}/open`, {})).status).toBe(200);
    slow.end(body.slice(10));
    expect(await answered).toBe(200);
    expect(await fs.readFile(desk.at('Business/Sales/Pipeline.md'), 'utf8')).toBe('Harbor Hotels said yes');
    await expect(fs.stat(desk.at('Private/Sales'))).rejects.toThrow();
  });

  it('tells the windows of the old one and hangs up', async () => {
    await both();
    const events = await fetch(`${desk.app.url}/api/events?workspace=${desk.app.ctx.info.workspace}`);
    const heard = events.text();
    await desk.open('Private');
    expect(await heard).toContain('{"type":"closed"}');
  });

  it('lets only one of two switches at the same moment win', async () => {
    await both();
    const ids = [idOf(desk.at('Private')), idOf(desk.at('Private'))];
    const answers = await Promise.all(ids.map((id) => desk.api('POST', `/api/workspaces/${id}/open`, {})));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it('stays where it is when the other one cannot be opened', async () => {
    await both();
    await fs.symlink(desk.at('Business/Sales'), desk.at('Link'), 'junction');
    await forge([
      { name: 'Kitewright', folder: desk.at('Business') },
      { name: 'Gone', folder: desk.at('Gone') },
      { name: 'Sly', folder: desk.at('Link') },
    ]);
    for (const [folder, code] of [['Gone', 'missing'], ['Link', 'shared']] as const) {
      const { status, body } = await desk.api('POST', `/api/workspaces/${idOf(desk.at(folder))}/open`, {});
      expect([status, body.error.code]).toEqual([409, code]);
    }
    expect((await desk.api('POST', '/api/workspaces/nothing/open', {})).status).toBe(404);
    expect(await paths()).toEqual(['Sales/Pipeline.md']);
    await expect(fs.stat(desk.at('Gone'))).rejects.toThrow();
  });
});

it('asks again before a plugin runs in another workspace', async () => {
  await both();
  for (const folder of ['Business', 'Private']) {
    await fs.mkdir(desk.at(folder, '.atlas/plugins/clock'), { recursive: true });
    await fs.writeFile(desk.at(folder, '.atlas/plugins/clock/manifest.json'), JSON.stringify({ id: 'clock', name: 'Clock', version: '1.0.0', may: ['write'] }));
    await fs.writeFile(desk.at(folder, '.atlas/plugins/clock/main.js'), 'export default () => {}');
  }
  const [clock] = (await desk.api('GET', '/api/plugins')).body;
  expect((await desk.api('PUT', '/api/plugins/clock', { on: true, rev: clock.rev })).status).toBe(200);
  await desk.open('Private');
  expect((await desk.api('GET', '/api/plugins')).body).toMatchObject([{ id: 'clock', rev: clock.rev, enabled: false }]);
  expect((await desk.api('GET', '/api/plugins/clock/code')).status).toBe(404);
  await desk.open('Business');
  expect((await desk.api('GET', '/api/plugins')).body).toMatchObject([{ id: 'clock', enabled: true }]);
});

describe('switching while a skill works', () => {
  let claude: FakeClaude;
  beforeEach(async () => void (claude = await fakeClaude()));
  afterEach(() => claude.remove());
  const begin = async (): Promise<string> => (await desk.api('POST', '/api/runs', { skillId: 'price-check', notePath: null, instruction: 'Compare', mode: 'new' })).body.id;
  const go = (body: object = {}) => desk.api('POST', `/api/workspaces/${idOf(desk.at('Private'))}/open`, body);

  it('asks first, and stops it only after a yes', async () => {
    await claude.play({ kind: 'hang' });
    await both();
    const old = desk.app.ctx;
    const id = await begin();
    await eventually(async () => expect(await claude.calls()).toHaveLength(1));
    for (const stop of [undefined, false, 'yes']) {
      const { status, body } = await go({ stop });
      expect([status, body.error]).toMatchObject([409, { code: 'running', details: { count: 1 } }]);
    }
    expect(desk.app.ctx).toBe(old);
    expect(old.runs.active()).toHaveLength(1);

    expect((await go({ stop: true })).status).toBe(200);
    expect(old.runs.list()).toMatchObject([{ id, status: 'stopped' }]);
    const { pid } = (await claude.calls())[0]!;
    await eventually(() => expect(() => process.kill(pid, 0)).toThrow());
    expect((await desk.api('GET', '/api/runs')).body).toEqual([]);
  });
});

describe('a skill in one workspace', () => {
  let claude: FakeClaude;
  beforeEach(async () => void (claude = await fakeClaude()));
  afterEach(() => claude.remove());
  const finish = async (skillId: string, more: object = {}): Promise<Run> => {
    const { body } = await desk.api<Run>('POST', '/api/runs', { skillId, notePath: null, instruction: 'Compare', mode: 'new', ...more });
    let done!: Run;
    await eventually(async () => {
      done = (await desk.api<Run[]>('GET', '/api/runs')).body.find(({ id }) => id === body.id)!;
      expect(done.status).not.toMatch(/queued|running/);
    });
    return done;
  };

  it('gets nothing of the other one: not its folder, not the names of its notes', async () => {
    await both();
    await claude.play({ kind: 'draft', reads: [{ name: 'Read', input: { file_path: desk.at('Business/Sales/Pipeline.md') } }] });
    await desk.open('Private');
    const run = await finish('price-check');
    expect(run.status).toBe('waiting');
    const [call] = await claude.calls();
    const { args, prompt, cwd } = call!;
    expect(await fs.realpath(cwd)).toBe(desk.at('Private'));
    // The only other folder is the one of the skill.
    expect(args.filter((arg) => arg === '--add-dir')).toHaveLength(1);
    expect(args[args.indexOf('--add-dir') + 1]).toBe(nodePath.join(claude.dir, 'skills', 'price-check'));
    expect(args).toContain('--restricted');
    expect(`${args.join(' ')} ${prompt}`).not.toMatch(/Business|Kitewright|Pipeline|Harbor/);
    expect(prompt).toContain('Health/Doctor.md');
    // A try to look into the other folder shows up as refused.
    expect(run.steps.map(({ text }) => text).join()).toMatch(/not read|Refused/i);
    expect(run.steps.map(({ text }) => text).join()).not.toContain('Pipeline');
  });

  it('cannot choose a note of the other one', async () => {
    await both();
    await desk.open('Private');
    for (const notePath of ['Sales/Pipeline.md', '../Business/Sales/Pipeline.md', desk.at('Business/Sales/Pipeline.md')]) {
      expect((await desk.api('POST', '/api/runs', { skillId: 'price-check', notePath, instruction: 'Go', mode: 'new' })).status, notePath).toBeGreaterThanOrEqual(400);
    }
    expect(await claude.calls()).toEqual([]);
  });

  it('does not start when the folder of the skill belongs to the other one', async () => {
    await both();
    await fs.mkdir(desk.at('Business/method'));
    await fs.writeFile(desk.at('Business/method/SKILL.md'), '---\nname: sly\ndescription: Reads too much.\n---\n\nGo');
    await fs.symlink(desk.at('Business/method'), nodePath.join(claude.dir, 'skills', 'sly'), 'junction');
    await fs.symlink(desk.root, nodePath.join(claude.dir, 'skills', 'wide'), 'junction');
    await fs.writeFile(desk.at('SKILL.md'), '---\nname: wide\ndescription: Holds everything.\n---\n\nGo');
    await desk.open('Private');
    for (const id of ['sly', 'wide']) expect(await finish(id)).toMatchObject({ status: 'failed', error: expect.stringContaining('another workspace') });
    expect(await claude.calls()).toEqual([]);
  });
});
