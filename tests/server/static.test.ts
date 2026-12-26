import * as fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import nodePath from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { PROJECT } from '../../server/project.ts';
import { sendStatic } from '../../server/static.ts';

let dir: string;
let server: http.Server;
let url: string;
beforeAll(async () => {
  dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-static-'));
  await fs.copyFile(nodePath.join(PROJECT, 'index.html'), nodePath.join(dir, 'index.html'));
  await fs.writeFile(nodePath.join(dir, 'icon.svg'), '<svg/>');
  server = http.createServer((req, res) => void sendStatic(dir, 'abc123', req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.close();
  await fs.rm(dir, { recursive: true });
});

it.each(['/', '/today', '/note/Sales/Pipeline.md'])('says in the page which workspace it is for: %s', async (path) => {
  const response = await fetch(url + path);
  expect(await response.text()).toContain('<meta name="atlas-workspace" content="abc123" />');
  expect(response.headers.get('cache-control')).toBe('no-store');
});

it('sends other files as they are', async () => {
  expect(await (await fetch(`${url}/icon.svg`)).text()).toBe('<svg/>');
  expect((await fetch(`${url}/missing.png`)).status).toBe(404);
});
