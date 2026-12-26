import nodePath from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AskRequest, OpenNote, Run } from '../../shared/types.ts';
import { addDays, toDay } from '../../shared/dates.ts';
import { RunStore } from '../../server/runs/store.ts';
import { fakeClaude, type FakeClaude } from '../helpers/skills.ts';
import { eventually, testServer, type TestServer } from '../helpers/server.ts';

const FILES = {
  'Marketing/Marketing.md': '# Marketing\n\n## Who is it for?\n\n## What do we say?\n\nWe say it saves an afternoon a week.\n',
  'Marketing/Ideas.md': 'A guest talk at the bakers\' fair.\n\nA page about counting stock in ten minutes.\n',
  'Marketing/Playbooks/Newsletter.md': '---\nskill: newsletter-draft\n---\n1. Choose one idea.\n2. Write it in 200 words.\n',
  'Strategy/Pricing.md': 'Forty a month for each place. SECRET-STRATEGY\n',
  'Templates/Interview.md': '## Who did we talk to?\n',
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

const today = toDay(new Date());
const start = addDays(today, 3);
const EVERYTHING = { area: null, notes: [] };
const get = async (id: string): Promise<Run> => (await server.api<Run[]>('GET', '/api/runs')).body.find((one) => one.id === id)!;
const until = async (id: string, status: Run['status']): Promise<Run> => {
  await eventually(async () => expect((await get(id)).status).toBe(status), 6000);
  return get(id);
};
const send = (ask: Partial<AskRequest>, more: object = {}) => server.api<Run & { message: string }>('POST', '/api/runs', { ask: { scope: EVERYTHING, strong: false, ...ask }, ...more });
const act = (id: string, action: string, body: object = {}) => server.api<Run>('POST', `/api/runs/${id}/${action}`, body);
const lastCall = async () => (await claude.calls()).at(-1)!;
const valueOf = (args: string[], name: string): string | undefined => args[args.indexOf(name) + 1];

const ANSWER = { title: 'Who buys', answer: 'Bakers do, see [[Ideas]].', from: ['Marketing/Ideas.md'], missing: [] };
const plan = (schedule: object[]) => ({
  goal: 'Ten bakers know us.',
  audience: 'Small bakeries.',
  stages: [{ stage: 'notice', ideas: [{ text: 'A guest talk', from: ['Marketing/Ideas.md'] }] }],
  schedule,
  numbers: [],
  missing: [],
});
const step = (day: string, task: string, carries = 0) => ({ day, task, minutes: 60, stage: 'notice', carries });

describe('a free question', () => {
  it('gets the chosen notes as text, no tools and the small model', async () => {
    await claude.play({ kind: 'draft', answer: ANSWER });
    const { body } = await send({ kind: 'question', scope: { area: 'marketing', notes: [] } }, { instruction: 'Who buys from us?' });
    const run = await until(body.id, 'waiting');
    expect(run).toMatchObject({ skillName: 'Question', skillId: '', mode: 'new', notePath: null });
    expect(run.draft).toMatchObject({ title: 'Who buys', path: 'Marketing/Who buys.md' });
    expect(run.draft!.content).toContain('- [[Ideas]]');

    const { args, prompt } = await lastCall();
    expect(valueOf(args, '--tools')).toBe('');
    expect(args).not.toContain('--add-dir');
    expect(args).toContain('--model=haiku');
    expect(args).toContain('--strict-mcp-config');
    expect(prompt).toContain('bakers\' fair');
    expect(prompt).not.toContain('SECRET-STRATEGY');
  });

  it('takes the large model only when somebody chose it', async () => {
    await claude.play({ kind: 'draft', answer: ANSWER });
    const { body } = await send({ kind: 'question', strong: true }, { instruction: 'Who buys from us?' });
    await until(body.id, 'waiting');
    expect((await lastCall()).args).toContain('--model=opus');
  });

  it('keeps its choice when changes are asked for', async () => {
    await claude.play({ kind: 'draft', answer: ANSWER });
    const { body } = await send({ kind: 'question', scope: { area: null, notes: ['Marketing/Ideas.md'] } }, { instruction: 'Who buys from us?' });
    await until(body.id, 'waiting');
    const again = await server.api<Run>('POST', '/api/runs', { revises: body.id, instruction: 'Shorter, please' });
    expect(await until(again.body.id, 'waiting')).toMatchObject({ skillName: 'Question', ask: { scope: { notes: ['Marketing/Ideas.md'] } } });
    const { prompt } = await lastCall();
    expect(prompt).toContain('- Shorter, please');
    expect(prompt).not.toContain('SECRET-STRATEGY');
  });

  it('refuses what makes no sense', async () => {
    for (const [ask, more, status] of [
      [{ kind: 'question' }, {}, 400],
      [{ kind: 'dance' }, { instruction: 'x' }, 400],
      [{ kind: 'question', scope: { area: 'nowhere', notes: [] } }, { instruction: 'x' }, 404],
      [{ kind: 'question', scope: { area: null, notes: ['Marketing/Gone.md'] } }, { instruction: 'x' }, 404],
      [{ kind: 'question', scope: { area: null, notes: ['../outside.md'] } }, { instruction: 'x' }, 400],
      [{ kind: 'week', start: addDays(today, -1), hours: 4 }, {}, 400],
      [{ kind: 'week', start: '2031-02-30', hours: 4 }, {}, 400],
      [{ kind: 'week', start, hours: 0 }, {}, 400],
      [{ kind: 'week', start, hours: 1000 }, {}, 400],
      [{ kind: 'fill' }, {}, 400],
      [{ kind: 'fill' }, { notePath: 'Marketing/Ideas.md' }, 409],
    ] as const) expect([ask, (await send(ask as Partial<AskRequest>, more)).status]).toEqual([ask, status]);
    expect(await claude.calls()).toEqual([]);
  });
});

describe('a marketing plan', () => {
  it('becomes a note whose tasks have days', async () => {
    await claude.play({ kind: 'draft', answer: plan([step(start, 'Write to the fair'), step(addDays(start, 30), 'Too late')]) });
    const { body } = await send({ kind: 'week', start, hours: 4, scope: { area: 'marketing', notes: [] } });
    const { draft } = await until(body.id, 'waiting');
    expect(draft!.path).toMatch(/^Marketing\/Plans\/Marketing .*\.md$/);
    await act(body.id, 'approve', { path: draft!.path, content: draft!.content });
    const saved = server.ctx.notebook.peek(draft!.path)!.meta;
    expect(saved.props.type).toBe('marketing-plan');
    expect(saved.tasks.map(({ text, due }) => [text, due])).toEqual([['Write to the fair (1 h)', start], ['Too late (1 h)', null]]);
  });

  it('takes along what the last one left, and gives it back on undo', async () => {
    const old = `---\ntype: marketing-plan\nfrom: ${addDays(today, -7)}\nto: ${addDays(today, -1)}\n---\n- [x] Done thing\n- [ ] Call the fair due:${addDays(today, -3)}\n- [ ] Print cards due:${addDays(today, -2)}\n`;
    await server.api('POST', '/api/notes', { path: 'Marketing/Plans/Old.md', content: old });
    await claude.play({ kind: 'draft', answer: plan([step(start, 'Call the fair', 1)]) });
    const { body } = await send({ kind: 'week', start, hours: 4, carry: true });
    expect(body.ask!.carried).toHaveLength(2);
    const { draft } = await until(body.id, 'waiting');
    expect((await lastCall()).prompt).toContain('1. Call the fair');
    expect(draft!.content).toContain('Still open in [[Old]]: Print cards');

    await act(body.id, 'approve', { path: draft!.path, content: draft!.content });
    const after = await server.read('Marketing/Plans/Old.md');
    expect(after).toContain('- [>] Call the fair');
    expect(after).toContain('- [ ] Print cards');
    await act(body.id, 'undo');
    expect(await server.read('Marketing/Plans/Old.md')).toBe(old);
  });
});

describe('filling in', () => {
  it('lists open notes, but no templates', async () => {
    const { body } = await server.api<OpenNote[]>('GET', '/api/ask/open');
    expect(body).toEqual([
      { path: 'Marketing/Marketing.md', playbook: false, open: 1, first: ['Who is it for?'] },
      { path: 'Marketing/Playbooks/Newsletter.md', playbook: true, open: 2, first: ['Choose one idea.', 'Write it in 200 words.'] },
    ]);
  });

  it('adds answers that name a note and leaves every other word alone', async () => {
    await claude.play({ kind: 'draft', answer: { answers: [{ part: 1, answer: 'Bakers with one shop.', from: ['Marketing/Ideas.md'] }, { part: 7, answer: 'No such part', from: ['Marketing/Ideas.md'] }] } });
    const { body } = await send({ kind: 'fill' }, { notePath: 'Marketing/Marketing.md' });
    const run = await until(body.id, 'waiting');
    expect(run).toMatchObject({ mode: 'edit', skillName: 'Fill in Marketing' });
    expect(run.draft!.content.replace('Bakers with one shop. (from [[Ideas]])\n\n', '')).toBe(FILES['Marketing/Marketing.md']);
  });

  it('refuses an answer without a source', async () => {
    await claude.play({ kind: 'draft', answer: { answers: [{ part: 1, answer: 'Everybody.', from: ['Marketing/Invented.md'] }] } });
    const { body } = await send({ kind: 'fill' }, { notePath: 'Marketing/Marketing.md' });
    expect((await until(body.id, 'failed')).error).toContain('do not answer');
    expect(await server.read('Marketing/Marketing.md')).toBe(FILES['Marketing/Marketing.md']);
  });

  it('works through a playbook in a new note', async () => {
    await claude.play({ kind: 'draft', answer: { answers: [{ part: 1, answer: 'The fair.', from: ['Marketing/Ideas.md'] }] } });
    const { body } = await send({ kind: 'fill' }, { notePath: 'Marketing/Playbooks/Newsletter.md' });
    const { draft, mode } = await until(body.id, 'waiting');
    expect(mode).toBe('new');
    expect(draft!.path).toBe('Marketing/Newsletter, worked through.md');
    expect(draft!.content).not.toContain('skill:');
    expect(draft!.content).toContain('1. Choose one idea.\n   - The fair. (from [[Ideas]])');
  });
});

it('keeps questions over a restart', async () => {
  await claude.play({ kind: 'draft', answer: ANSWER });
  const { body } = await send({ kind: 'question', scope: { area: 'marketing', notes: [] } }, { instruction: 'Who buys?' });
  const before = await until(body.id, 'waiting');
  const store = new RunStore(nodePath.join(server.ctx.vault.root, '.atlas', 'runs'));
  expect((await store.load()).find(({ id }) => id === body.id)?.ask).toEqual(before.ask);
});
