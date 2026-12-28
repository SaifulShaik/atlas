import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TalkDesk } from '../../server/talk/desk.ts';
import type { UsageLog } from '../../shared/talk/usage.ts';
import type { TalkEvent } from '../../shared/types.ts';
import { eventually, testServer, type TestServer } from '../helpers/server.ts';
import { fakeClaude, type FakeClaude } from '../helpers/skills.ts';

let claude: FakeClaude;
let server: TestServer;

beforeEach(async () => {
  claude = await fakeClaude({});
  server = await testServer({
    'Strategy/Pricing.md': '# Pricing\n\nDunmarrow pays 116 a month for one clock.\n',
    'Daily/Routines/Day.md': '---\ntype: routine\n---\n\n## Steps\n\n- 06:10 Run\n',
    'Sales/Leads.md': '- [ ] Call Penhallow\n',
  });
});
afterEach(async () => {
  await server.close();
  await claude.remove();
});

const headers = (): Record<string, string> => ({ 'x-atlas': '1', 'x-atlas-workspace': server.ctx.info.workspace, 'content-type': 'application/json' });
async function say(said: string, { done = '', signal }: { done?: string; signal?: AbortSignal } = {}): Promise<{ text: string; last: TalkEvent; pieces: number }> {
  const response = await fetch(`${server.url}/api/talk`, { method: 'POST', headers: headers(), body: JSON.stringify({ said, done }), signal });
  const events = (await response.text()).trim().split('\n').map((line) => JSON.parse(line) as TalkEvent);
  const words = events.flatMap((event) => (event.type === 'text' ? event.text : []));
  return { text: words.join(''), last: events.at(-1)!, pieces: words.length };
}

describe('a conversation', () => {
  it('goes on in one process, and tells the workspace only when it changed', async () => {
    await claude.play({ kind: 'draft', talk: [{ when: 'pricing', say: 'Dunmarrow pays the most. Does that still feel right?' }] });
    const first = await say('What do we know about pricing?');
    expect(first).toMatchObject({ text: 'Dunmarrow pays the most. Does that still feel right?', last: { type: 'end' } });
    expect(first.pieces).toBeGreaterThan(3);
    await say('Not really.', { done: 'Added a task.' });
    await server.write('Sales/Penhallow.md', 'New.\n');
    await eventually(() => expect(server.ctx.notebook.has('Sales/Penhallow.md')).toBe(true));
    await say('Something new happened.');
    const calls = await claude.calls();
    expect(new Set(calls.map(({ pid }) => pid)).size).toBe(1);
    expect(calls[0]!.prompt).toContain('- 6:10 am Run (routine)');
    expect(calls[0]!.prompt).toContain('- Call Penhallow');
    expect(calls[0]!.prompt).toContain('File: Strategy/Pricing.md');
    expect(calls[1]!.prompt).not.toContain('Areas:');
    expect(calls[1]!.prompt).toContain('Added a task.');
    expect(calls[2]!.prompt).toContain('Notes, latest first: New:\n- Penhallow (in Sales)');
    // What it has read already is not sent again.
    expect(calls[2]!.prompt).not.toContain('Call Penhallow');
  });

  it('knows a routine that begins later', async () => {
    await server.write('Daily/Routines/Day.md', '---\ntype: routine\nstarts: 2999-01-01\n---\n\n## To take\n\n- Iron\n');
    await eventually(() => expect(server.ctx.notebook.list().find(({ path }) => path === 'Daily/Routines/Day.md')?.props).toMatchObject({ starts: expect.anything() }));
    await say('I take that at 8.');
    const { prompt } = (await claude.calls())[0]!;
    expect(prompt).toContain('The routine, which begins on 2999-01-01');
    expect(prompt).toContain('- Iron');
    expect(prompt).not.toContain('there is no routine yet');
  });

  it('gives Claude no tools, no folder and nothing of the setup of this computer', async () => {
    await say('Hello');
    const [{ args, cwd, env }] = (await claude.calls()) as [Awaited<ReturnType<FakeClaude['calls']>>[number]];
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    for (const flag of ['--restricted', '--safe-mode', '--strict-mcp-config', '--no-session-persistence']) expect(args).toContain(flag);
    expect(args.join('\n')).not.toMatch(/--add-dir|--allowedTools|--dangerously|--mcp-config\n/);
    expect(args).toContain('--model=haiku');
    expect(cwd).not.toContain(server.dir);
    expect(await fs.readdir(cwd)).toEqual([]);
    expect(env.CLAUDE_CODE_DISABLE_ATTACHMENTS).toBe('1');
    expect((await server.api('DELETE', '/api/talk')).status).toBe(200);
    await eventually(async () => expect(await fs.stat(cwd).catch(() => null)).toBeNull());
  });

  it('stops an answer when nobody listens any more, and goes on', async () => {
    await claude.play({ kind: 'draft', talk: [{ when: 'story', say: 'Once upon a time. '.repeat(200), pace: 5 }, { say: 'Sure.' }] });
    const stop = new AbortController();
    const response = await fetch(`${server.url}/api/talk`, { method: 'POST', headers: headers(), body: JSON.stringify({ said: 'Tell me a story' }), signal: stop.signal });
    await response.body!.getReader().read();
    stop.abort();
    const begun = Date.now();
    expect((await say('Thank you, something else')).text).toBe('Sure.');
    expect(Date.now() - begun).toBeLessThan(1500);
    expect(new Set((await claude.calls()).map(({ pid }) => pid)).size).toBe(1);
  });

  it('is forgotten when it ends', async () => {
    await say('My secret word is heron');
    await server.api('DELETE', '/api/talk');
    await say('What did I say?');
    const calls = await claude.calls();
    expect(calls[1]!.pid).not.toBe(calls[0]!.pid);
    expect(calls[1]!.prompt).not.toContain('heron');
  });

  it('counts the tokens of every answer, and keeps no words', async () => {
    const config = process.env.ATLAS_CONFIG;
    process.env.ATLAS_CONFIG = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-usage-'));
    await claude.play({ kind: 'draft', usage: { input_tokens: 5, cache_creation_input_tokens: 95, cache_read_input_tokens: 1000, output_tokens: 30 }, talk: [{ say: 'Sure.' }] });
    await say('Tell me about Dunmarrow.');
    await say('And more.');
    await eventually(async () => {
      const { body } = await server.api<UsageLog>('GET', '/api/talk/usage');
      const days = Object.values(body);
      expect(days).toHaveLength(1);
      expect(days[0]!.talk).toEqual({ times: 2, fresh: 200, again: 2000, wrote: 60 });
      expect(JSON.stringify(body)).not.toContain('Dunmarrow');
    });
    await fs.rm(process.env.ATLAS_CONFIG, { recursive: true });
    process.env.ATLAS_CONFIG = config;
  });

  it('starts ahead of the first word, and only when Claude can be used', async () => {
    expect((await server.api('POST', '/api/talk/ready')).body).toMatchObject({ found: true, problem: null });
    expect(server.ctx.talk.running).toBe(true);
    await server.api('DELETE', '/api/talk');
    process.env.ATLAS_CLAUDE = '/nowhere/claude';
    expect((await server.api('POST', '/api/talk/ready')).body.problem).toMatch(/not found/);
    expect(server.ctx.talk.running).toBe(false);
    expect((await say('Hello')).last).toMatchObject({ type: 'problem', text: expect.stringMatching(/not found/) });
  });

  it('says what went wrong, and works again afterwards', async () => {
    for (const [scenario, words] of [
      [{ kind: 'old' }, /too old/],
      [{ kind: 'extra-tool' }, /more tools than Atlas allows/],
      [{ kind: 'broken' }, /stopped before/],
      [{ kind: 'result', result: { result: "You've hit your usage limit" } }, /clear commands still work/],
    ] as const) {
      await claude.play(scenario);
      expect((await say('Hello')).last, scenario.kind).toMatchObject({ type: 'problem', text: expect.stringMatching(words) });
    }
    await claude.play({ kind: 'draft' });
    expect(await say('Hello')).toMatchObject({ text: 'Okay.', last: { type: 'end' } });
  });

  it('refuses nothing and far too much', async () => {
    expect((await server.api('POST', '/api/talk', { said: '  ' })).status).toBe(400);
    expect((await server.api('POST', '/api/talk', { said: 'x'.repeat(20_000) })).status).toBe(400);
    expect((await server.api('POST', '/api/talk', { said: 'Hello' }, { 'x-atlas': '' })).status).toBe(403);
  });
});

describe('the one Claude Code that stays open', () => {
  const never = new AbortController().signal;
  const talk = async (desk: TalkDesk, said: string): Promise<string | null> => desk.say({ said, done: '' }, () => {}, never);

  it('ends when nobody talks, and the next one knows what was said', async () => {
    const desk = new TalkDesk(server.ctx, { quiet: 100 });
    await talk(desk, 'My word is heron');
    await eventually(() => expect(desk.running).toBe(false));
    await talk(desk, 'What was it?');
    const calls = await claude.calls();
    expect(calls[1]!.pid).not.toBe(calls[0]!.pid);
    expect(calls[1]!.prompt).toContain('They said: My word is heron\nYou said: Okay.');
    await desk.close();
  });

  it('does not wait for ever', async () => {
    // Long enough for the second one to start on a busy computer.
    const desk = new TalkDesk(server.ctx, { patience: 2000 });
    await claude.play({ kind: 'hang' });
    expect(await talk(desk, 'Hello')).toMatch(/did not answer in time/);
    await claude.play({ kind: 'draft' });
    expect(await talk(desk, 'Hello')).toBeNull();
    await desk.close();
  });

  it('makes room for a new one before its money is spent', async () => {
    const desk = new TalkDesk(server.ctx, { budget: 0.01 });
    await claude.play({ kind: 'draft', cost: 0.005 });
    for (const said of ['One', 'Two', 'Three']) await talk(desk, said);
    const calls = await claude.calls();
    expect(calls[1]!.pid).toBe(calls[0]!.pid);
    expect(calls[2]!.pid).not.toBe(calls[0]!.pid);
    await desk.close();
    expect(desk.running).toBe(false);
  });
});
