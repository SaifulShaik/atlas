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

describe('addresses written in another way', () => {
  // The route is found by the path alone, so the checks have to look at the same path.
  it.each(['//x/api/vault', '/./api/vault', '/x/../api/vault', 'http://x/api/vault'])('does not let %s past the checks', async (path) => {
    const host = `127.0.0.1:${app.port}`;
    expect(await raw('GET', path, { host, origin: 'https://evil.example' })).toBe(403);
    expect(await raw('POST', path.replace('vault', 'notes'), { host, 'content-type': 'application/json' }, '{"path":"B.md"}')).toBe(403);
  });

  it('answers an address that is none', async () => {
    expect(await raw('GET', '//[', { host: `127.0.0.1:${app.port}` })).toBe(400);
  });
});

describe('a page of another workspace', () => {
  const code = async (method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<unknown> => {
    const { status, body: answer } = await app.api(method, path, body, headers);
    return status === 200 ? 200 : `${status} ${answer.error.code}`;
  };

  it('may not change anything, and neither may one that does not say where it belongs', async () => {
    for (const id of ['', 'demo', '0123456789abcdef', `${app.ctx.info.workspace}, x`]) {
      const other = { 'x-atlas-workspace': id };
      expect(await code('PUT', '/api/notes/A.md', other, { content: 'theirs', baseRev: null })).toBe('409 other_workspace');
      expect(await code('DELETE', '/api/notes/A.md', other)).toBe('409 other_workspace');
      expect(await code('POST', '/api/notes', other, { path: 'B.md' })).toBe('409 other_workspace');
      expect(await code('PUT', '/api/settings', other, { name: 'Theirs' })).toBe('409 other_workspace');
      expect(await code('POST', '/api/runs/x/approve', other, { path: 'B.md', content: 'x' })).toBe('409 other_workspace');
      expect(await code('POST', '/api/files?name=a.png', other, {})).toBe('409 other_workspace');
    }
    expect(await raw('DELETE', '/api/notes/A.md', { host: `127.0.0.1:${app.port}`, 'x-atlas': '1' })).toBe(409);
    expect(await app.read('A.md')).toBe('secret');
  });

  it('gets no notes and no pictures either', async () => {
    expect(await code('GET', '/api/vault', { 'x-atlas-workspace': 'demo' })).toBe('409 other_workspace');
    for (const path of ['/api/files/a.png', '/api/events', '/api/notes/A.md']) expect(await raw('GET', `${path}?workspace=demo`, { host: `127.0.0.1:${app.port}` })).toBe(409);
    // Saying two things at once does not help.
    expect(await raw('GET', `/api/notes/A.md?workspace=${app.ctx.info.workspace}&workspace=demo`, { host: `127.0.0.1:${app.port}` })).toBe(409);
    expect(await raw('GET', `/api/notes/A.md?workspace=${app.ctx.info.workspace}`, { host: `127.0.0.1:${app.port}` })).toBe(200);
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
    const text = await fetch(`${app.url}/api/notes`, { method: 'POST', headers: { 'x-atlas': '1', 'x-atlas-workspace': app.ctx.info.workspace, 'content-type': 'application/json' }, body: '{' });
    expect(text.status).toBe(400);
  });
});
