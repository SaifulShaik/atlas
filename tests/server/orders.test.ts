import { afterAll, beforeAll, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { doJob, type Job } from '../../server/talk/hands.ts';
import type { JobEvent } from '../../shared/talk/jobs.ts';
import { testServer, type TestServer } from '../helpers/server.ts';
import { fakeClaude, type FakeClaude } from '../helpers/skills.ts';

let server: TestServer;
let claude: FakeClaude;
beforeAll(async () => {
  claude = await fakeClaude({});
  server = await testServer({ 'Inbox/A.md': 'Text' });
});
afterAll(async () => {
  await server.close();
  await claude.remove();
});

const order = { id: 'a', at: 480, days: [1, 2], say: 'tell me the news', aloud: true, since: 5, ran: null, last: null };

it('keeps what Atlas does by itself outside of the notes, checked', async () => {
  expect((await server.api('GET', '/api/orders')).body).toEqual([]);
  expect((await server.api('PUT', '/api/orders', { orders: [order, { ...order, id: '../x' }, { id: 'b' }] })).body).toEqual([order]);
  expect((await server.api('GET', '/api/orders')).body).toEqual([order]);
  const files = await fs.readdir(server.dir, { recursive: true });
  expect(files.filter((file) => /order/i.test(file))).toEqual([]);
  await server.api('PUT', '/api/orders', {});
  expect((await server.api('GET', '/api/orders')).body).toEqual([]);
});

it('lets a job that nobody watches only look', async () => {
  const job: Job = { on: 'mac', alone: true, hard: false, yes: false, said: 'look at my downloads', before: '', soFar: 'Two files.', calendar: '' };
  const run = async (more: Partial<Job> = {}): Promise<JobEvent | undefined> => {
    const events: JobEvent[] = [];
    await doJob({ ...job, ...more }, { kind: 'personal', path: os.tmpdir() }, (event) => events.push(event), new AbortController().signal);
    return events.at(-1);
  };
  await claude.play({ kind: 'draft', answer: { answer: 'One new file.', question: '', stuck: false } });
  expect(await run()).toMatchObject({ type: 'done', answer: 'One new file.' });
  const [call] = (await claude.calls()).slice(-1);
  const text = JSON.stringify(call);
  expect(text).toContain('"Read,Glob,Grep"');
  expect(text).toContain('nobody is there now');
  expect(text).toContain('Two files.');

  // The large model, which can click and write, does not take over.
  const before = (await claude.calls()).length;
  await claude.play({ kind: 'draft', answer: { answer: '', question: '', page: '', events: [], stuck: true } });
  expect(await run()).toMatchObject({ type: 'problem', text: expect.stringContaining('when you are here') });
  expect((await claude.calls()).length).toBe(before + 1);
});

it.skipIf(process.platform === 'win32')('has no place for it that others can read', async () => {
  await server.api('PUT', '/api/orders', { orders: [order] });
  const folder = nodePath.join(process.env.ATLAS_CONFIG!, 'orders');
  for (const file of await fs.readdir(folder)) expect((await fs.stat(nodePath.join(folder, file))).mode & 0o077).toBe(0);
});
