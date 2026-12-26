import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Area, Bootstrap, Run, Settings, SetupRequest, StarterNote } from '../../shared/types.ts';
import { DEFAULT_AREAS, PERSONAL_AREAS } from '../../shared/areas.ts';
import { toDay } from '../../shared/dates.ts';
import { buildGraph } from '../../shared/links.ts';
import { parseNote } from '../../shared/parse.ts';
import { PROJECT } from '../../server/project.ts';
import { makeDemoVault } from '../../server/demo.ts';
import { start } from '../../server/main.ts';
import { planStarter, readStarter, settleDemoRuns } from '../../server/starter.ts';
import { revOf } from '../../server/vault.ts';
import { testServer, type TestServer } from '../helpers/server.ts';

const starter = await readStarter();
const personal = await readStarter('personal');
const TODAY = '2026-03-04';

/** The default areas under other names. Areas with an empty name are left out. */
const named = (names: Record<string, string>): Area[] =>
  DEFAULT_AREAS.map((area) => ({ ...area, name: names[area.id] ?? area.name, folder: names[area.id] ?? area.name })).filter((area) => area.name);

function check(areas: Area[], usual = DEFAULT_AREAS) {
  const plan = planStarter(usual === DEFAULT_AREAS ? starter : personal, areas, TODAY, usual);
  const notes = [...plan].map(([path, content]) => parseNote({ path, content, created: 0, modified: 0, rev: '', areas }));
  const graph = buildGraph(notes);
  return { plan, notes, graph, broken: graph.broken.map(({ from, target }) => `${from}: ${target}`) };
}

describe('planning the starter notes', () => {
  it.each([['business', DEFAULT_AREAS], ['personal', PERSONAL_AREAS]])('leaves no broken link and no empty section, whichever areas are chosen: %s', (_, usual) => {
    for (let choice = 1; choice < 1 << usual.length; choice++) {
      const areas = usual.filter((_, i) => choice & (1 << i));
      const label = areas.map((area) => area.name).join(', ');
      const { plan, notes, broken } = check(areas, usual);
      expect(broken, label).toEqual([]);
      for (const [path, text] of plan) {
        if (path.startsWith('Templates/')) continue;
        expect(text, `${path} with ${label}`).not.toMatch(/^#+ .*\n+(?:#|$(?![^]))/m);
        expect(text, `${path} with ${label}`).not.toMatch(/\n{3}|\{\{/);
      }
      for (const area of areas) {
        const home = notes.find((note) => note.path === `${area.name}/${area.name}.md`);
        expect(home?.tasks.length, `${area.name} with ${label}`).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it.each<[string, Record<string, string>]>([
    ['new names', { people: 'Team', operations: 'Finance' }],
    ['two names swapped', { strategy: 'Sales', sales: 'Strategy' }],
    ['lower case', { strategy: 'strategy', knowledge: 'KNOWLEDGE' }],
    ['names of notes', { sales: 'Pipeline', strategy: 'Pricing', product: 'How it works' }],
    ['names of templates', { sales: 'Customer', people: 'Person', product: 'Start here' }],
    ['accents, signs and dots', { knowledge: 'Café & Müller (R&D), v2.0', product: "What we've made" }],
    ['a new name and areas left out', { people: 'Crew', strategy: '', knowledge: '', engineering: '' }],
  ])('follows %s', (_, names) => {
    const areas = named(names);
    const { notes, graph, broken } = check(areas);
    expect(broken).toEqual([]);
    const start = graph.out.get('Start here.md')!;
    for (const area of areas) {
      const home = `${area.name}/${area.name}.md`;
      expect(notes.find((note) => note.path === home)?.area).toBe(area.id);
      expect(start).toContain(home);
      // Every note of the area still hangs on its own home note, not on one with a similar name.
      for (const note of notes) if (note.area === area.id && note.path !== home) expect(graph.out.get(home), note.path).toContain(note.path);
    }
  });

  it('gives a note a number when an area takes its name', () => {
    const { plan } = check(named({ sales: 'Pipeline' }));
    expect(plan.get('Pipeline/Pipeline.md')).toContain('in the [[Pipeline 2]]');
    expect(plan.has('Pipeline/Pipeline 2.md')).toBe(true);
  });

  it('takes out whole lines and sentences, never half of one', () => {
    const { plan } = check(DEFAULT_AREAS.filter((area) => area.id === 'product'));
    expect(plan.get('Start here.md')).toContain('decide what the next week is for. If you miss a week');
    expect(plan.get('Templates/Decision.md')?.trimEnd()).toMatch(/when we look at it again\.$/);
    expect(plan.get('CLAUDE.md')).toContain('- [[Product]]:');
    expect(plan.get('CLAUDE.md')).not.toContain('[[Sales]]');
  });

  it('fills in today, except in templates', () => {
    const { plan } = check(DEFAULT_AREAS);
    expect(plan.get('Start here.md')).toContain(`due:${TODAY}`);
    expect(plan.get('Templates/Person.md')).toContain('{{date}}');
  });
});

describe('setting up a vault', () => {
  let app: TestServer;
  afterEach(() => app?.close());

  const all = DEFAULT_AREAS.map(({ id, name }) => ({ id, name }));
  const send = (change: Partial<SetupRequest> | Record<string, unknown> = {}) => app.api('POST', '/api/setup', { name: 'Kitewright', areas: all, starter: true, ...change });
  const files = async (): Promise<string[]> => (await fs.readdir(app.dir)).filter((name) => name !== '.atlas').sort();

  it('writes the notes, saves the settings and ends the first run', async () => {
    app = await testServer();
    expect((await app.api<Bootstrap>('GET', '/api/vault')).body.vault.firstRun).toBe(true);
    const promised = (await app.api<StarterNote[]>('GET', '/api/setup')).body;

    const areas = all.filter((area) => area.id !== 'engineering').map((area) => (area.id === 'people' ? { ...area, name: '  Team ' } : area));
    expect(await send({ areas })).toEqual({ status: 200, body: { open: 'Start here.md' } });

    const { body } = await app.api<Bootstrap>('GET', '/api/vault');
    expect(body.vault).toMatchObject({ name: 'Kitewright', firstRun: false });
    expect(body.settings.areas.map((area) => area.name)).toEqual(['Strategy', 'Product', 'Marketing', 'Sales', 'Operations', 'Team', 'Knowledge']);
    expect(body.settings.areas.find((area) => area.id === 'people')).toMatchObject({ folder: 'Team', region: 'occipital-right', hue: 6 });
    expect(body.notes).toHaveLength(promised.filter((note) => note.area !== 'engineering').length);
    expect(buildGraph(body.notes).broken).toEqual([]);
    expect(body.folders).toEqual(expect.arrayContaining(['Inbox', 'Daily', 'Templates', 'Files', 'Team/Playbooks']));
    expect(await app.read('Start here.md')).toContain(`due:${toDay(new Date())}`);
    expect(await app.read('CLAUDE.md')).toContain('[[Team]]');
    const saved = JSON.parse(await app.read('.atlas/settings.json')) as Settings;
    expect(saved.name).toBe('Kitewright');
  });

  it('asks again when it was closed before the end, but not in a vault that was emptied', async () => {
    const dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-test-'));
    const firstRun = async (): Promise<boolean> => {
      const running = await start({ vaultDir: dir });
      await running.close();
      return running.ctx.info.firstRun;
    };
    try {
      expect([await firstRun(), await firstRun()]).toEqual([true, true]);
      await fs.mkdir(nodePath.join(dir, 'Sales'));
      expect(await firstRun()).toBe(false);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('creates only the folders when the starter notes are off', async () => {
    app = await testServer();
    expect((await send({ name: '', starter: false, areas: [{ id: 'sales', name: 'Sales' }] })).body).toEqual({ open: null });
    expect(await files()).toEqual(['Daily', 'Files', 'Inbox', 'Sales', 'Templates']);
    const { body } = await app.api<Bootstrap>('GET', '/api/vault');
    expect(body.vault).toMatchObject({ name: 'My startup', firstRun: false });
    expect(body.notes).toEqual([]);
  });

  it('refuses a vault that has notes, also when they arrived a moment ago', async () => {
    app = await testServer();
    await app.write('Sales/Kept.md', 'mine');
    const answer = await send();
    expect(answer.status).toBe(409);
    expect(answer.body.error.code).toBe('not_empty');
    expect(await files()).toEqual(['Sales']);
    expect((await app.api<Settings>('GET', '/api/settings')).body.name).toBe('My startup');
  });

  it('lets only one of two windows do it', async () => {
    app = await testServer();
    const answers = await Promise.all([send(), send({ name: 'Other' })]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect((await app.api<Bootstrap>('GET', '/api/vault')).body.vault.name).toBe('Kitewright');
  });

  it('keeps files that are there and takes back its own when something is in the way', async () => {
    app = await testServer({ 'CLAUDE.md': 'my own rules', 'Files/plan.pdf': 'pdf' });
    await fs.mkdir(nodePath.join(app.dir, 'Strategy/Strategy.md'), { recursive: true });
    expect((await send()).status).toBe(409);
    expect((await app.api<Bootstrap>('GET', '/api/vault')).body.notes).toEqual([]);

    await fs.rmdir(nodePath.join(app.dir, 'Strategy/Strategy.md'));
    expect((await send()).status).toBe(200);
    expect(await app.read('CLAUDE.md')).toBe('my own rules');
    expect(await app.read('Files/plan.pdf')).toBe('pdf');
  });

  it('forgets the notes it took back, even when they were seen in the meantime', async () => {
    app = await testServer();
    await fs.mkdir(nodePath.join(app.dir, 'Strategy/Strategy.md'), { recursive: true });
    // As if the folder watcher looked after every single file.
    const { vault, notebook } = app.ctx;
    const create = vault.create.bind(vault);
    vault.create = async (path, content) => {
      const note = await create(path, content);
      await notebook.rescan();
      return note;
    };
    expect((await send()).status).toBe(409);
    expect(notebook.list()).toEqual([]);
  });

  it('explains names it cannot use', async () => {
    app = await testServer();
    const message = async (areas: unknown): Promise<string> => {
      const answer = await send({ areas });
      expect(answer.status).toBe(400);
      return answer.body.error.message;
    };
    expect(await message([])).toBe('Keep at least one area.');
    expect(await message([{ id: 'sales', name: ' ' }])).toBe('Give the area a name.');
    expect(await message([{ id: 'sales', name: 'Q&A?' }])).toContain('?');
    expect(await message([{ id: 'sales', name: '../up' }])).toContain('dot');
    expect(await message([{ id: 'sales', name: 'inbox' }])).toContain('Atlas needs the folder');
    expect(await message([{ id: 'sales', name: 'Same' }, { id: 'people', name: 'same' }])).toContain('Two areas are called');
    expect(await message([{ id: 'garden', name: 'Garden' }])).toContain('not one of the areas');
    expect(await files()).toEqual([]);
  });
});

describe('example runs of the sample company', () => {
  it('happened a short while ago and fit the notes in the copy', async () => {
    const dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-test-'));
    try {
      await fs.cp(nodePath.join(PROJECT, 'templates/demo'), dir, { recursive: true });
      // The loader moves dates, so the note in the copy is not the one the draft was written from.
      await fs.appendFile(nodePath.join(dir, 'Strategy/Price per town.md'), '\nMoved.\n');
      const now = Date.UTC(2031, 6, 15, 12);
      await settleDemoRuns(dir, now);
      const read = async (path: string): Promise<string> => fs.readFile(nodePath.join(dir, path), 'utf8');
      const runs = await Promise.all((await fs.readdir(nodePath.join(dir, '.atlas/runs'))).map(async (name) => JSON.parse(await read(`.atlas/runs/${name}`)) as Run));
      expect(runs.map((run) => run.status).sort()).toEqual(['approved', 'failed', 'waiting', 'waiting']);
      for (const run of runs) {
        const times = [run.createdAt, run.startedAt, ...run.steps.map((step) => step.at), run.finishedAt, run.decidedAt].filter((time) => time !== null);
        expect(times, run.id).toEqual([...times].sort((a, b) => a - b));
        expect(times.at(-1)).toBeLessThan(now);
        expect(times[0]).toBeGreaterThan(now - 90 * 86_400_000);
      }
      const edit = runs.find((run) => run.mode === 'edit')!;
      const note = await read(edit.notePath!);
      expect(note).toContain('Moved.');
      expect(edit.draft).toMatchObject({ before: note, baseRev: revOf(note), path: edit.notePath });
      expect(edit.draft!.content).not.toBe(note);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('are ready when the demo opens', async () => {
    const dir = await makeDemoVault(nodePath.join(PROJECT, 'templates/demo'));
    try {
      const run = JSON.parse(await fs.readFile(nodePath.join(dir, '.atlas/runs/demo-1.json'), 'utf8')) as Run;
      expect(run.createdAt).toBeGreaterThan(Date.now() - 90 * 86_400_000);
      expect(run.draft!.baseRev).toBe(revOf(await fs.readFile(nodePath.join(dir, run.notePath!), 'utf8')));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
