import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import nodePath from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testServer, type TestServer } from '../helpers/server.ts';

let app: TestServer;
beforeAll(async () => {
  app = await testServer({ 'A.md': 'secret' });
});
afterAll(() => app.close());

/** fetch() hides some headers, so these requests are sent by hand. */
const raw = (method: string, path: string, headers: Record<string, string> = {}, body = ''): Promise<number> =>
  new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port: app.port, method, path, headers }, (res) => {
      res.resume();
      resolve(res.statusCode!);
    });
    request.on('error', reject);
    request.end(body);
  });

describe('only the app itself may ask', () => {
  const self = () => ({ host: `127.0.0.1:${app.port}` });

  it('answers its own page', async () => {
    expect(await raw('GET', '/api/vault', { ...self(), origin: `http://127.0.0.1:${app.port}`, 'sec-fetch-site': 'same-origin' })).toBe(200);
  });

  it('refuses other host names, which stops DNS rebinding', async () => {
    expect(await raw('GET', '/api/vault', { host: `evil.example:${app.port}` })).toBe(403);
    expect(await raw('GET', '/', { host: 'evil.example' })).toBe(403);
  });

  it('refuses other websites', async () => {
    expect(await raw('GET', '/api/vault', { ...self(), origin: 'https://evil.example' })).toBe(403);
    expect(await raw('GET', '/api/notes/A.md', { ...self(), 'sec-fetch-site': 'cross-site' })).toBe(403);
    expect(await raw('GET', '/api/notes/A.md', { ...self(), origin: 'null' })).toBe(403);
  });

  it('refuses changes without the app header', async () => {
    expect(await raw('POST', '/api/notes', { ...self(), 'content-type': 'application/json' }, '{"path":"B.md"}')).toBe(403);
    expect(await raw('DELETE', '/api/notes/A.md', self())).toBe(403);
  });
});

describe('stays inside the vault', () => {
  const bad = ['../secret.md', '..%2Fsecret.md', '%2Fetc%2Fpasswd.md', '.atlas/settings.json', 'a/../../b.md', 'a%00.md', 'C:%5Cx.md', '.env.md'];
  it.each(bad)('refuses %s', async (path) => {
    expect([400, 404]).toContain(await raw('GET', `/api/notes/${path}`, { host: `127.0.0.1:${app.port}` }));
    expect([400, 404]).toContain(await raw('GET', `/api/files/${path}`, { host: `127.0.0.1:${app.port}` }));
  });

  it('does not follow links that lead out', async () => {
    const outside = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-out-'));
    await fs.writeFile(nodePath.join(outside, 'x.md'), 'private');
    await fs.symlink(outside, nodePath.join(app.dir, 'link'));
    expect((await app.api('GET', '/api/notes/link/x.md')).status).toBe(403);
    expect((await app.api('POST', '/api/notes', { path: 'link/new.md', content: 'x' })).status).toBe(403);
    expect(await fs.readdir(outside)).toEqual(['x.md']);
    await fs.rm(outside, { recursive: true });
  });

  it.each(['.atlas', '.atlas/runs', '.atlas/settings.json', '.atlas/tidy.json'])('does not open a vault where %s is a link', async (name) => {
    const dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-links-'));
    const vault = nodePath.join(dir, 'vault');
    const other = nodePath.join(dir, 'other');
    await fs.mkdir(nodePath.dirname(nodePath.join(vault, name)), { recursive: true });
    await fs.mkdir(other);
    await fs.writeFile(nodePath.join(other, 'settings.json'), '{"mine":true}');
    await fs.symlink(name.endsWith('.json') ? nodePath.join(other, 'settings.json') : other, nodePath.join(vault, name));
    await expect(testServer({}, vault)).rejects.toThrow(/is a link to another place/);
    expect(await fs.readFile(nodePath.join(other, 'settings.json'), 'utf8')).toBe('{"mine":true}');
    expect(await fs.readdir(other)).toEqual(['settings.json']);
    await fs.rm(dir, { recursive: true });
  });
});

describe('answers', () => {
  it('sends a strict content policy', async () => {
    const { headers } = await fetch(`${app.url}/api/vault`);
    expect(headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('turns mistakes into readable errors', async () => {
    expect((await app.api('GET', '/api/nope')).status).toBe(404);
    expect((await app.api('PATCH', '/api/vault', {})).status).toBe(405);
    expect((await app.api('POST', '/api/notes', { path: 5 })).body.error.message).toBeTruthy();
    const text = await fetch(`${app.url}/api/notes`, { method: 'POST', headers: { 'x-atlas': '1', 'content-type': 'application/json' }, body: '{' });
    expect(text.status).toBe(400);
  });
});
