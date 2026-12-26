import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Run, RunRequest } from '../../shared/types.ts';
import { RunQueue } from '../../server/runs.ts';
import { DRAFT, fakeClaude, type FakeClaude } from '../helpers/skills.ts';
import { eventually, testServer, type TestServer } from '../helpers/server.ts';

const NOTE = '---\nstatus: draft\n---\nFirst line.\nSecond line.\nThird line.\n';
const FILES = {
  'Strategy/Pricing.md': NOTE,
  'Strategy/Playbooks/Check.md': '---\nskill: price-check\n---\nCompare [[Pricing]].\n',
  'Marketing/Home.md': 'Home',
  'Inbox/Idea.md': 'An idea',
};

let claude: FakeClaude;
let server: TestServer;

beforeEach(async () => {
  claude = await fakeClaude();
  server = await testServer(FILES);
});
afterEach(async () => {
  await server.close();
  await claude.remove();
});

const run = async (id: string): Promise<Run> => (await server.api<Run[]>('GET', '/api/runs')).body.find((one) => one.id === id)!;
const until = async (id: string, status: Run['status']): Promise<Run> => {
  await eventually(async () => expect((await run(id)).status).toBe(status), 6000);
  return run(id);
};
const begin = async (request: Partial<RunRequest & { revises: string }> = {}): Promise<Run> => {
  const { status, body } = await server.api<Run>('POST', '/api/runs', { skillId: 'price-check', notePath: 'Strategy/Pricing.md', instruction: 'Compare the prices', mode: 'new', ...request });
  expect(body).toMatchObject({ status: expect.stringMatching(/queued|running/) });
  expect(status).toBe(200);
  return body;
};
const act = (id: string, action: string, body: object = {}) => server.api('POST', `/api/runs/${id}/${action}`, body);
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

it('stops everything that works or waits', async () => {
  await claude.play({ kind: 'hang' });
  const runs = [await begin(), await begin(), await begin()];
  await eventually(async () => expect(await claude.calls()).toHaveLength(2));
  expect(server.ctx.runs.active()).toHaveLength(3);
  await server.ctx.runs.stopAll();
  expect(server.ctx.runs.active()).toEqual([]);
  for (const { id } of runs) expect((await run(id)).status).toBe('stopped');
  for (const { pid } of await claude.calls()) await eventually(() => expect(alive(pid)).toBe(false));
});

describe('a run', () => {
  it('makes a draft, and saves it only after a yes', async () => {
    await claude.play({ kind: 'draft', cost: 0.034, reads: [{ name: 'Read', input: { file_path: 'Strategy/Pricing.md' } }, { name: 'Grep', input: { pattern: 'churn|leav' } }] });
    const { id } = await begin();
    const done = await until(id, 'waiting');
    expect(done).toMatchObject({ skillName: 'Price check', costUsd: 0.034, error: null, savedPath: null, draft: { ...DRAFT, path: 'Strategy/Price for small places.md', before: null } });
    expect(done.steps.map(({ text }) => text)).toEqual(['Reading the skill', 'Reading Pricing', 'Searching for churn or leav', 'Writing the draft']);
    await expect(server.read('Strategy/Price for small places.md')).rejects.toThrow();

    const answer = await act(id, 'approve', { path: 'Marketing/My name.md', content: 'My own words.\n' });
    expect(answer.body).toMatchObject({ status: 'approved', savedPath: 'Marketing/My name.md' });
    expect(await server.read('Marketing/My name.md')).toBe('My own words.\n');
    expect((await act(id, 'approve', { path: 'Marketing/Again.md', content: 'x' })).status).toBe(409);

    expect((await act(id, 'undo')).body).toMatchObject({ status: 'waiting', savedPath: null });
    await expect(server.read('Marketing/My name.md')).rejects.toThrow();
  });

  it('gives Claude no way to do anything but read', async () => {
    process.env.CLAUDECODE = '1';
    process.env.CLAUDE_CODE_ENTRYPOINT = 'cli';
    const { id } = await begin({ instruction: 'Compare [[Pricing]] with --model=evil' });
    delete process.env.CLAUDECODE;
    delete process.env.CLAUDE_CODE_ENTRYPOINT;
    await until(id, 'waiting');
    const [call] = await claude.calls();
    const { args, env, prompt, cwd } = call!;
    expect(await fs.realpath(cwd)).toBe(await fs.realpath(server.dir));
    expect(args.slice(0, 4)).toEqual(['-p', '--restricted', '--strict-mcp-config', '--no-session-persistence']);
    expect(args[args.indexOf('--tools') + 1]).toBe('Glob,Grep,Read');
    expect(args[args.indexOf('--permission-prompts') + 1]).toBe('none');
    const blocked = args.indexOf('--disallowedTools') + 1;
    expect(args.slice(blocked, blocked + 4)).toEqual(['Read(./.atlas/**)', 'Read(./.git/**)', 'Read(**/.env*)', '--permission-prompts']);
    expect(args[args.indexOf('--add-dir') + 1]).toBe(nodePath.join(claude.dir, 'skills', 'price-check'));
    expect(Number(args[args.indexOf('--max-budget-usd') + 1])).toBeGreaterThan(0);
    expect(args.some((arg) => arg.startsWith('--model'))).toBe(false);
    expect(args.join(' ')).not.toContain('evil');
    expect(env).not.toHaveProperty('CLAUDECODE');
    expect(env).not.toHaveProperty('CLAUDE_CODE_ENTRYPOINT');
    expect(env.CLAUDE_CODE_DISABLE_ATTACHMENTS).toBe('1');
    expect(prompt).toContain('- [[Pricing]] is Strategy/Pricing.md');
    expect(prompt).toContain('Work out who pays more');
  });

  it('passes on the model from the settings', async () => {
    await server.api('PUT', '/api/settings', { skills: { model: 'haiku' } });
    await until((await begin()).id, 'waiting');
    expect((await claude.calls())[0]!.args).toContain('--model=haiku');
  });

  it('refuses what makes no sense', async () => {
    const send = (body: object) => server.api('POST', '/api/runs', { skillId: 'price-check', notePath: null, instruction: 'Go', mode: 'new', ...body });
    expect((await send({ instruction: '  ' })).status).toBe(400);
    expect((await send({ skillId: 'nobody' })).status).toBe(404);
    expect((await send({ skillId: 12 })).status).toBe(404);
    expect((await send({ notePath: '../outside.md' })).status).toBe(400);
    expect((await send({ notePath: 'Strategy/Gone.md' })).status).toBe(404);
    expect((await send({ mode: 'edit' })).status).toBe(400);
    expect((await send({ revises: 'nothing' })).status).toBe(404);
    expect((await act('nothing', 'approve')).status).toBe(404);
    await claude.play({ kind: 'draft', signedOut: true });
    const { status, body } = await send({});
    expect(status).toBe(409);
    expect(body.error.message).toContain('not signed in');
    expect((await server.api('GET', '/api/runs')).body).toEqual([]);
  });

  it('puts a draft without a note in the area of the skill, and never into a playbook folder', async () => {
    expect((await until((await begin({ notePath: null })).id, 'waiting')).draft!.path).toBe('Strategy/Price for small places.md');
    expect((await until((await begin({ notePath: 'Strategy/Playbooks/Check.md' })).id, 'waiting')).draft!.path).toBe('Strategy/Price for small places.md');
    expect((await until((await begin({ skillId: 'week-in-review', notePath: 'Inbox/Idea.md' })).id, 'waiting')).draft!.path).toBe('Inbox/Price for small places.md');
  });
});

describe('saving a draft', () => {
  const draftFor = async (request: Partial<RunRequest> = {}): Promise<Run> => until((await begin(request)).id, 'waiting');

  it('refuses paths that lead somewhere else or name an instruction file', async () => {
    const { id } = await draftFor();
    for (const path of ['../out.md', '/tmp/out.md', '.claude/skills/x/SKILL.md', '.atlas/settings.json', 'Strategy/CLAUDE.md', 'agents.md', 'Strategy/no-ending', 'a\\b.md', 'Strategy/a:b.md', null, 7]) {
      expect((await act(id, 'approve', { path, content: 'x' })).status, String(path)).toBe(400);
    }
    expect((await act(id, 'approve', { path: 'Strategy/Pricing.md', content: 'x' })).status).toBe(409);
    expect((await act(id, 'approve', { path: 'Strategy/New.md' })).status).toBe(400);
    expect(await server.read('Strategy/Pricing.md')).toBe(NOTE);
    expect((await run(id)).status).toBe('waiting');
  });

  it('applies changes to a note, and takes them back', async () => {
    await claude.play({ kind: 'draft', answer: { ...DRAFT, content: '```markdown\nFirst line.\nBetter line.\nThird line.\n```' } });
    const { id, draft } = await draftFor({ mode: 'edit' });
    const wanted = NOTE.replace('Second', 'Better');
    // The properties were missing in the answer, and come back.
    expect(draft).toMatchObject({ before: NOTE, content: wanted, path: 'Strategy/Pricing.md' });
    expect((await act(id, 'approve', { path: 'Inbox/Idea.md', content: wanted })).body).toMatchObject({ savedPath: 'Strategy/Pricing.md' });
    expect(await server.read('Strategy/Pricing.md')).toBe(wanted);
    expect(await server.read('Inbox/Idea.md')).toBe('An idea');
    expect((await act(id, 'undo')).status).toBe(200);
    expect(await server.read('Strategy/Pricing.md')).toBe(NOTE);
    expect((await act(id, 'approve', { path: '', content: wanted })).status).toBe(200);
    await server.api('PUT', '/api/notes/Strategy/Pricing.md', { content: 'Later words.', baseRev: null });
    expect((await act(id, 'undo')).status).toBe(409);
    expect(await server.read('Strategy/Pricing.md')).toBe('Later words.');
  });

  it('does not overwrite a note that changed since', async () => {
    const answer = NOTE.replace('First', 'Better first');
    await claude.play({ kind: 'draft', answer: { ...DRAFT, content: answer } });
    const { id } = await draftFor({ mode: 'edit' });
    const newer = NOTE.replace('Third', 'My third');
    await server.write('Strategy/Pricing.md', newer);
    const refused = await act(id, 'approve', { path: '', content: answer });
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toContain('fits the newer text');
    expect(await server.read('Strategy/Pricing.md')).toBe(newer);
    const { draft } = await run(id);
    expect(draft).toMatchObject({ before: newer, content: newer.replace('First', 'Better first') });
    expect((await act(id, 'approve', { path: '', content: draft!.content })).status).toBe(200);
    expect(await server.read('Strategy/Pricing.md')).toBe(draft!.content);
  });

  it('keeps the draft when both changed the same line, and shows what would be lost', async () => {
    const answer = NOTE.replace('Second', 'Better second');
    await claude.play({ kind: 'draft', answer: { ...DRAFT, content: answer } });
    const { id } = await draftFor({ mode: 'edit' });
    await server.write('Strategy/Pricing.md', NOTE.replace('Second', 'My second'));
    expect((await act(id, 'approve', { path: '', content: answer })).body.error.message).toContain('what would be lost');
    expect((await run(id)).draft).toMatchObject({ before: NOTE.replace('Second', 'My second'), content: answer });
  });

  it('follows a note that moved, and turns into a new note when it is gone', async () => {
    const answer = NOTE.replace('Second', 'Better');
    await claude.play({ kind: 'draft', answer: { ...DRAFT, content: answer } });
    const [first, second] = [await draftFor({ mode: 'edit' }), await draftFor({ mode: 'edit' })];
    await server.api('POST', '/api/move', { from: 'Strategy/Pricing.md', to: 'Marketing/Prices.md' });
    expect((await act(first.id, 'approve', { path: '', content: answer })).body).toMatchObject({ savedPath: 'Marketing/Prices.md' });
    const gone = await act(second.id, 'approve', { path: '', content: answer });
    expect(gone.body.error.code).toBe('gone');
    expect(await run(second.id)).toMatchObject({ mode: 'new', status: 'waiting' });
    expect((await act(second.id, 'approve', { path: 'Strategy/Pricing.md', content: answer })).status).toBe(200);
  });

  it('keeps a rejected draft, and can bring it back', async () => {
    const { id } = await draftFor();
    expect((await act(id, 'reject')).body).toMatchObject({ status: 'rejected', draft: DRAFT });
    expect((await act(id, 'undo')).body).toMatchObject({ status: 'waiting', decidedAt: null });
  });
});

describe('asking for changes', () => {
  it('starts again with the earlier draft and the new words', async () => {
    const first = await until((await begin()).id, 'waiting');
    const second = await begin({ revises: first.id, instruction: 'Make it shorter' });
    expect(second).toMatchObject({ revises: first.id, skillId: 'price-check', notePath: 'Strategy/Pricing.md' });
    expect((await run(first.id)).status).toBe('rejected');
    await until(second.id, 'waiting');
    const { prompt } = (await claude.calls()).at(-1)!;
    expect(prompt).toContain('Compare the prices');
    expect(prompt).toContain('- Make it shorter');
    expect(prompt).toContain('Small places pay less');
  });

  it('lets only one of two decisions at the same moment win', async () => {
    const first = await until((await begin()).id, 'waiting');
    const again = { revises: first.id, instruction: 'Shorter' };
    const answers = await Promise.all([
      server.api('POST', '/api/runs', again),
      server.api('POST', '/api/runs', again),
      server.api('POST', `/api/runs/${first.id}/approve`, { path: 'Strategy/Saved.md', content: 'Saved' }),
    ]);
    expect(answers.filter(({ status }) => status < 300)).toHaveLength(1);
    expect(answers.filter(({ status }) => status === 409)).toHaveLength(2);
    const saved = await server.read('Strategy/Saved.md').then(() => true, () => false);
    expect((await run(first.id)).status).toBe(saved ? 'approved' : 'rejected');
  });

  it('gives the earlier draft back when the new one does not work out', async () => {
    const first = await until((await begin()).id, 'waiting');
    await claude.play({ kind: 'broken' });
    await until((await begin({ revises: first.id, instruction: 'Shorter' })).id, 'failed');
    expect((await run(first.id)).status).toBe('waiting');
  });

  it.each(['broken', 'hang'] as const)('never leaves a moment without the earlier draft (%s)', async (kind) => {
    const first = await until((await begin()).id, 'waiting');
    await claude.play({ kind });
    const { events } = server.ctx;
    const send = events.send.bind(events);
    const missing: string[] = [];
    events.send = (event) => {
      send(event);
      // Looks at everything as soon as the current step is over, before anything reaches the disk.
      if (event.type === 'run') queueMicrotask(() => {
        const [earlier, later] = [first.id, event.run.id].map((id) => server.ctx.runs.list().find((one) => one.id === id)!);
        if (['failed', 'stopped'].includes(later!.status) && earlier!.status !== 'waiting') missing.push(later!.status);
      });
    };
    const second = await begin({ revises: first.id, instruction: 'Shorter' });
    if (kind === 'hang') await act(second.id, 'stop');
    await until(second.id, kind === 'hang' ? 'stopped' : 'failed');
    expect((await run(first.id)).status).toBe('waiting');
    expect(missing).toEqual([]);
  });
});

describe('the queue', () => {
  it('works on two at a time', async () => {
    await claude.play({ kind: 'hang' });
    const runs = [await begin(), await begin(), await begin()];
    await eventually(async () => expect(await claude.calls()).toHaveLength(2));
    expect((await run(runs[2]!.id)).status).toBe('queued');
    await claude.play({ kind: 'draft' });
    expect((await act(runs[0]!.id, 'stop')).body.status).toBe('stopped');
    await until(runs[2]!.id, 'waiting');
    expect((await act(runs[2]!.id, 'stop')).status).toBe(409);
  });

  it('ends the process and its children', async () => {
    await claude.play({ kind: 'child' });
    const { id } = await begin();
    let child = 0;
    await eventually(async () => expect((child = Number(await fs.readFile(nodePath.join(nodePath.dirname(claude.command), 'child'), 'utf8')))).toBeGreaterThan(0));
    const [call] = await claude.calls();
    expect(alive(child)).toBe(true);
    await act(id, 'stop');
    await eventually(() => expect([alive(child), alive(call!.pid)]).toEqual([false, false]));
    expect((await run(id)).status).toBe('stopped');
  });

  it('tells every window what happens', async () => {
    const seen: string[] = [];
    const { events } = server.ctx;
    const send = events.send.bind(events);
    events.send = (event) => {
      if (event.type === 'run') seen.push(event.run.status);
      send(event);
    };
    await until((await begin()).id, 'waiting');
    expect(new Set(seen)).toEqual(new Set(['queued', 'running', 'waiting']));
  });

  it('keeps runs over a restart, and says which ones were cut off', async () => {
    const done = await until((await begin()).id, 'waiting');
    await claude.play({ kind: 'hang' });
    const { id } = await begin();
    await until(id, 'running');
    // As if the computer had been switched off: the file still says "running".
    await fs.writeFile(`${server.dir}/.atlas/runs/broken.json`, '{"id": "brok');
    await fs.writeFile(`${server.dir}/.atlas/runs/other-name.json`, JSON.stringify(done));
    const again = await RunQueue.open(server.ctx, server.ctx.skills);
    expect(again.list().map(({ status }) => status).sort()).toEqual(['failed', 'waiting']);
    expect(again.list().find((one) => one.id === id)!.error).toContain('Atlas was closed');
    await again.close();
  });

  it('forgets the oldest decided runs', async () => {
    const queue = await RunQueue.open(server.ctx, server.ctx.skills, { history: 2 });
    for (let i = 0; i < 4; i++) {
      const { id } = await queue.start({ skillId: 'price-check', notePath: null, instruction: 'Go', mode: 'new' });
      await eventually(() => expect(queue.list().find((one) => one.id === id)!.status).toBe('waiting'));
      if (i) await queue.reject(id);
    }
    expect(queue.list().map(({ status }) => status)).toEqual(['rejected', 'rejected', 'waiting']);
    await queue.close();
    expect(await fs.readdir(`${server.dir}/.atlas/runs`)).toHaveLength(3);
  });

  it('stops a run that takes too long, and lets only so many wait', async () => {
    await claude.play({ kind: 'stubborn' });
    const queue = await RunQueue.open(server.ctx, server.ctx.skills, { time: 300, atOnce: 1, waiting: 2 });
    const go = () => queue.start({ skillId: 'price-check', notePath: null, instruction: 'Go', mode: 'new' });
    const first = await go();
    const second = await go();
    await expect(go()).rejects.toThrow('Enough runs are waiting');
    await queue.stop(second.id);
    await eventually(() => expect(first).toMatchObject({ status: 'failed', error: expect.stringContaining('longer than') }), 5000);
    await queue.close();
  });
});

describe('failures', () => {
  const cases: [string, Parameters<FakeClaude['play']>[0], RegExp][] = [
    ['an old version', { kind: 'old' }, /too old/],
    ['no network', { kind: 'offline' }, /could not be reached/],
    ['a wrong key', { kind: 'bad-key' }, /not signed in/],
    ['half an answer', { kind: 'broken' }, /did not send a draft/],
    ['an answer without a draft', { kind: 'no-answer' }, /did not send a draft/],
    ['tools it should not have', { kind: 'extra-tool' }, /more tools than Atlas allows/],
    ['the usage limit', { kind: 'result', result: { api_error_status: 429, result: "You've hit your usage limit" } }, /usage limit/],
    ['the spending limit', { kind: 'result', result: { subtype: 'error_max_budget_usd' } }, /spending limit/],
    ['signed out', { kind: 'result', result: { result: 'Not logged in · Please run /login' } }, /not signed in/],
  ];
  it.each(cases)('explains %s', async (_name, scenario, message) => {
    await claude.play(scenario);
    const failed = await until((await begin()).id, 'failed');
    expect(failed.error).toMatch(message);
    expect(failed.draft).toBeNull();
  });
});
