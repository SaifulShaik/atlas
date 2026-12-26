import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SkillFile, SkillMeta } from '../../shared/types.ts';
import { fakeClaude, type FakeClaude } from '../helpers/skills.ts';
import { testServer, type TestServer } from '../helpers/server.ts';

let claude: FakeClaude;
let server: TestServer;
const file = async (path: string, content: string): Promise<void> => {
  await fs.mkdir(nodePath.dirname(path), { recursive: true });
  await fs.writeFile(path, content);
};
const list = async (): Promise<SkillMeta[]> => (await server.api<SkillMeta[]>('GET', '/api/skills')).body;
const find = async (id: string): Promise<SkillMeta | undefined> => (await list()).find((skill) => skill.id === id);

beforeAll(async () => {
  claude = await fakeClaude();
  await file(`${claude.dir}/skills/stray-colon/SKILL.md`, '---\nname: stray-colon\ndescription: Write a blog article. Use when: someone asks for content\ntools: Read\n---\n\nText\n');
  await file(`${claude.dir}/skills/no-properties/SKILL.md`, '# Plan a workshop\n\nPlan a workshop for one day.\nWith breaks.\n\nMore.\n');
  await file(`${claude.dir}/skills/folded/SKILL.md`, '\uFEFF---\nname: folded\ndescription: >-\n  Sort old invoices\n  by supplier.\n---\n');
  await file(`${claude.dir}/skills/empty/SKILL.md`, '');
  await file(`${claude.dir}/skills/not-a-skill/README.md`, '# Nothing here\n');
  await file(`${claude.dir}/skills/price-check/examples/SKILL.md`, '---\nname: inner\ndescription: An example inside a skill.\n---\n');

  const plugin = (name: string): string => `${claude.dir}/plugins/cache/market/${name}/1.0.0`;
  await file(`${claude.dir}/plugins/installed_plugins.json`, JSON.stringify({ version: 2, plugins: { 'desk@market': [{ scope: 'user', installPath: plugin('desk') }], 'single@market': [{ installPath: plugin('single') }], 'off@market': [{ installPath: plugin('off') }] } }));
  await file(`${claude.dir}/settings.json`, JSON.stringify({ enabledPlugins: { 'desk@market': true, 'single@market': true, 'off@market': false } }));
  await file(`${plugin('desk')}/.claude-plugin/plugin.json`, JSON.stringify({ name: 'desk', skills: ['./more', '../../../../../skills'] }));
  await file(`${plugin('desk')}/skills/answer-ticket/SKILL.md`, '---\nname: answer-ticket\ndescription: Answer a support ticket for a customer.\n---\n');
  await file(`${plugin('desk')}/more/close-ticket/SKILL.md`, '---\nname: close-ticket\ndescription: Close a support ticket.\n---\n');
  await file(`${plugin('desk')}/vendor/other/SKILL.md`, '---\nname: other\ndescription: Not part of the plugin.\n---\n');
  await file(`${plugin('single')}/.claude-plugin/plugin.json`, JSON.stringify({ name: 'single', skills: ['./'] }));
  await file(`${plugin('single')}/SKILL.md`, '---\nname: single\ndescription: One skill in the top folder.\n---\n');
  await file(`${plugin('off')}/skills/hidden/SKILL.md`, '---\nname: hidden\ndescription: Switched off.\n---\n');

  server = await testServer({
    '.claude/skills/our-voice/SKILL.md': '---\nname: our-voice\ndescription: How we write marketing copy and social media posts.\n---\n',
    '.claude/skills/price-check/SKILL.md': '---\nname: price-check\ndescription: The personal one wins.\n---\n',
  });
  await fs.mkdir(`${server.dir}/.claude/skills/way-out`, { recursive: true });
  await fs.symlink(`${claude.dir}/skills/bug-hunt/SKILL.md`, `${server.dir}/.claude/skills/way-out/SKILL.md`);
});
afterAll(async () => {
  await server.close();
  await claude.remove();
});

describe('the skill library', () => {
  it('finds personal, plugin and vault skills', async () => {
    const skills = await list();
    const ids = skills.map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining(['price-check', 'desk:answer-ticket', 'desk:close-ticket', 'single:single', 'our-voice']));
    expect(new Set(ids).size).toBe(ids.length);
    expect(skills.find(({ id }) => id === 'desk:answer-ticket')).toMatchObject({ source: 'plugin', plugin: 'desk', area: 'sales' });
    expect(skills.find(({ id }) => id === 'our-voice')).toMatchObject({ source: 'vault', plugin: null, area: 'marketing' });
    expect(skills.find(({ id }) => id === 'price-check')).toMatchObject({ source: 'personal', area: 'strategy', hasScripts: true });
  });

  it('leaves out what is switched off, broken, nested or outside', async () => {
    const ids = (await list()).map(({ id }) => id);
    for (const id of ['off:hidden', 'empty', 'not-a-skill', 'examples', 'inner', 'desk:other', 'desk:price-check', 'way-out']) expect(ids).not.toContain(id);
  });

  it('copes with front matter it cannot read', async () => {
    expect(await find('stray-colon')).toMatchObject({ name: 'stray-colon', description: 'Write a blog article. Use when: someone asks for content' });
    expect(await find('no-properties')).toMatchObject({ name: 'Plan a workshop', description: 'Plan a workshop for one day. With breaks.' });
    expect(await find('folded')).toMatchObject({ description: 'Sort old invoices by supplier.' });
  });

  it('gives the text and files of one skill, but not where it lives', async () => {
    const { status, body } = await server.api<SkillFile>('GET', '/api/skills/price-check');
    expect(status).toBe(200);
    expect(body.content).toContain('# Price check');
    expect(body.files).toEqual(['examples/SKILL.md', 'references/value-metrics.md', 'scripts/tiers.py']);
    expect(JSON.stringify(body)).not.toContain(claude.dir);
    expect((await server.api('GET', '/api/skills/desk%3Aanswer-ticket')).status).toBe(200);
    expect((await server.api('GET', '/api/skills/..%2F..%2Fsettings.json')).status).toBe(404);
  });

  it('notices changes, and follows the area the founder chose', async () => {
    await claude.addSkill('fresh', 'Plan a sprint and the product backlog.');
    expect(await find('fresh')).toMatchObject({ area: 'product' });
    await server.api('PUT', '/api/settings', { skills: { areas: { fresh: 'people', 'bug-hunt': '' } } });
    expect(await find('fresh')).toMatchObject({ area: 'people' });
    expect(await find('bug-hunt')).toMatchObject({ area: null });
    await fs.rm(`${claude.dir}/skills/fresh`, { recursive: true });
    expect(await find('fresh')).toBeUndefined();
  });

  it('says how Claude Code is doing, and nothing about the account', async () => {
    await claude.play({ kind: 'draft', signedOut: true });
    const out = await server.api('GET', '/api/claude');
    expect(out.body).toEqual({ found: true, version: '9.9.9', problem: expect.stringContaining('not signed in') });
    await claude.play({ kind: 'draft' });
    expect((await server.api('GET', '/api/claude')).body).toEqual({ found: true, version: '9.9.9', problem: null });
    const command = process.env.ATLAS_CLAUDE;
    process.env.ATLAS_CLAUDE = '/nowhere/claude';
    expect((await server.api('GET', '/api/claude')).body).toEqual({ found: false, version: null, problem: expect.stringContaining('was not found') });
    process.env.ATLAS_CLAUDE = command;
  });
});
