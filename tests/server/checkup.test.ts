import { afterEach, beforeEach, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import type { Check } from '../../shared/talk/checkup.ts';
import { toDay } from '../../shared/dates.ts';
import { testServer, type TestServer } from '../helpers/server.ts';
import { fakeClaude, type FakeClaude } from '../helpers/skills.ts';

let server: TestServer;
let claude: FakeClaude;
beforeEach(async () => {
  claude = await fakeClaude({});
  server = await testServer({ 'Inbox/A.md': 'Text' });
});
afterEach(async () => {
  await server.close();
  await claude.remove();
});

const look = async (): Promise<Record<string, Check['state']>> => Object.fromEntries((await server.api<Check[]>('GET', '/api/checkup')).body.map(({ name, state }) => [name, state]));

it('says what works, costs nothing, and leaves nothing behind', async () => {
  expect(await look()).toEqual({ Claude: 'works', 'Your notes': 'works', Weather: 'off' });
  expect(await claude.calls()).toEqual([]);
  expect((await fs.readdir(server.dir, { recursive: true })).filter((file) => file.includes('check-'))).toEqual([]);
});

it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('finds a folder that cannot be written', async () => {
  const inside = `${server.dir}/.atlas`;
  await fs.mkdir(inside, { recursive: true });
  await fs.chmod(inside, 0o500);
  try {
    expect((await look())['Your notes']).toBe('broken');
  } finally {
    await fs.chmod(inside, 0o700);
  }
});

it('counts the answers that needed no Claude', async () => {
  const free = async (): Promise<number> => (await server.api('GET', '/api/talk/usage')).body[toDay(new Date())]?.free ?? 0;
  const before = await free();
  await Promise.all([1, 2, 3].map(() => server.api('POST', '/api/talk/free', {})));
  expect(await free()).toBe(before + 3);
});
