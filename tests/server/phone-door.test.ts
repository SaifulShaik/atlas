import { X509Certificate } from 'node:crypto';
import * as fs from 'node:fs/promises';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import tls from 'node:tls';
import nodePath from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DoorOptions } from '../../server/phone/door.ts';
import type { PhoneStatus } from '../../shared/types.ts';
import { fakeMac } from '../helpers/phone.ts';
import { eventually } from '../helpers/server.ts';
import { testDesk, type TestDesk } from '../helpers/workspaces.ts';

/** Everything here stays on 127.0.0.1. The tests stand in for the network. */
let desk: TestDesk;
let config: string;
let address: string | null;
let now: number;
let mac: ReturnType<typeof fakeMac>;

const begin = (door: Partial<DoorOptions> = {}, options: object = {}): Promise<TestDesk> =>
  testDesk({ 'Business/Sales/Calls.md': '- [ ] Ring Ana due:2026-03-09\n', 'Business/Files/a.png': 'png', 'Private/Diary.md': 'private words' }, { phone: { dir: config, link: mac.link, door: { port: 0, now: () => now, address: async () => address, ...door } }, ...options });

beforeEach(async () => {
  config = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-door-'));
  address = '127.0.0.1';
  now = Date.now();
  mac = fakeMac();
  desk = await begin();
});
afterEach(async () => {
  await desk.close();
  await fs.rm(config, { recursive: true, force: true });
});

const status = async (): Promise<PhoneStatus['access']> => (await desk.api<PhoneStatus>('GET', '/api/phone')).body.access;
const turn = (on: unknown) => desk.api('PUT', '/api/phone/access', { on });
const newCode = async (): Promise<string> => new URL((await desk.api('POST', '/api/phone/code')).body.url).hash.slice(1);

interface Answer {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
  code?: string;
}

/** Sends a request like a phone. It trusts only the certificate that Atlas has made, for exactly this address. */
async function ask(method: string, path: string, { cookie, body, headers = {}, home }: { cookie?: string; body?: unknown; headers?: Record<string, string | undefined>; home?: string } = {}): Promise<Answer> {
  const { hostname, port } = new URL(home ?? (await status()).home!);
  const ca = await fs.readFile(nodePath.join(config, 'phone', 'cert.pem'));
  const text = typeof body === 'string' ? body : body === undefined ? '' : JSON.stringify(body);
  const all = { 'x-atlas': '1', 'x-atlas-workspace': desk.app.ctx.info.workspace, ...(body === undefined ? {} : { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(text)) }), ...(cookie ? { cookie } : {}), ...headers };
  return new Promise((resolve, reject) => {
    const request = https.request({ hostname, port, method, path, ca, agent: false, checkServerIdentity: (_, cert) => tls.checkServerIdentity(hostname, cert), headers: Object.fromEntries(Object.entries(all).filter(([, value]) => value !== undefined)) }, (res) => {
      let answer = '';
      res.setEncoding('utf8');
      res.on('data', (part: string) => (answer += part));
      res.on('end', () => {
        let code: string | undefined;
        try {
          code = JSON.parse(answer).error?.code;
        } catch {
          // A page, not JSON.
        }
        resolve({ status: res.statusCode!, headers: res.headers, text: answer, code });
      });
      res.on('error', reject);
    });
    request.on('error', reject);
    request.end(text);
  });
}

/** Connects a phone and returns its cookie. */
async function connect(name = 'Test phone'): Promise<string> {
  const { status: answer, headers } = await ask('POST', '/api/pair', { body: { code: await newCode(), name } });
  expect(answer).toBe(200);
  return headers['set-cookie']![0]!.split(';')[0]!;
}

describe('while it is off', () => {
  it('nothing listens, and the Mac is not asked to watch the network', async () => {
    expect(await status()).toEqual({ on: false, home: null, fingerprint: null, problem: null, waitingUntil: null, devices: [] });
    expect((await desk.api('POST', '/api/phone/code')).body.error.code).toBe('closed');
    await expect(fs.readdir(nodePath.join(config, 'phone'))).rejects.toThrow();
    expect(mac.mac.asked).toEqual([]);
  });

  it('cannot be reached any more after it was on', async () => {
    await turn(true);
    const { home } = await status();
    const cookie = await connect();
    await turn(false);
    await expect(ask('GET', '/', { cookie, home: home! })).rejects.toThrow(/ECONNREFUSED/);
    expect(await status()).toMatchObject({ on: false, home: null });
    await desk.restart();
    expect((await status()).home).toBeNull();
  });
});

describe('where it opens', () => {
  it.each(['0.0.0.0', '::', '8.8.8.8', '100.64.1.2', '169.254.3.4', 'localhost'])('never at %s', async (wrong) => {
    address = wrong;
    expect((await turn(true)).body.error.message).toMatch(/not in one/);
    expect(await status()).toMatchObject({ on: false, home: null });
  });

  it('listens at the one address, with encryption only', async () => {
    await turn(true);
    const { home, fingerprint } = await status();
    expect(home).toMatch(/^https:\/\/127\.0\.0\.1:\d+$/);
    const cert = new X509Certificate(await fs.readFile(nodePath.join(config, 'phone', 'cert.pem')));
    expect(cert.fingerprint256).toBe(fingerprint);
    await expect(fetch(home!.replace('https', 'http'))).rejects.toThrow();
    if (process.platform !== 'win32') expect((await fs.stat(nodePath.join(config, 'phone', 'key.pem'))).mode & 0o777).toBe(0o600);
  });

  it('stays closed without openssl, and says so', async () => {
    await desk.close();
    desk = await begin({ openssl: async () => null });
    expect((await turn(true)).body.error.message).toContain('openssl');
    expect(await status()).toMatchObject({ on: false, home: null });
  });

  it('says when its port is taken', async () => {
    const other = net.createServer();
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
    await desk.close();
    desk = await begin({ port: (other.address() as net.AddressInfo).port });
    expect((await turn(true)).body.error.message).toContain('in use');
    other.close();
  });

  it('closes in another network, and opens again when the computer is back', async () => {
    await turn(true);
    const cookie = await connect();
    const { home } = await status();
    expect(mac.mac.asked).toContainEqual({ ask: 'network.follow', on: true });
    address = '10.0.0.9';
    mac.mac.tell('network');
    await eventually(async () => expect(await status()).toMatchObject({ on: true, home: null, problem: expect.stringContaining('another network') }));
    await expect(ask('GET', '/', { cookie, home: home! })).rejects.toThrow();
    address = '127.0.0.1';
    mac.mac.tell('network');
    await eventually(async () => expect(await status()).toMatchObject({ problem: null, home: expect.stringContaining('127.0.0.1') }));
    expect((await ask('GET', '/api/vault', { cookie })).status).toBe(200);
  });

  it('opens again after a start, with the same certificate and phones', async () => {
    await turn(true);
    const cookie = await connect();
    const { fingerprint } = await status();
    await desk.restart();
    expect((await status()).fingerprint).toBe(fingerprint);
    expect((await ask('GET', '/api/vault', { cookie })).status).toBe(200);
  });

  it('never opens for the sample company', async () => {
    await turn(true);
    await desk.restart({ demo: true, list: undefined, vaultDir: desk.at('Business') });
    expect((await status()).home).toBeNull();
    expect((await turn(true)).body.error.code).toBe('demo');
  });
});

describe('connecting a phone', () => {
  beforeEach(() => turn(true));

  it('takes a code from this computer once and gives a cookie no page can read', async () => {
    const { body } = await desk.api('POST', '/api/phone/code');
    expect(body.url).toMatch(/^https:\/\/127\.0\.0\.1:\d+\/pair#[\w-]{32}$/);
    expect((await status()).waitingUntil).toBe(body.until);
    const code = body.url.split('#')[1];
    const { headers } = await ask('POST', '/api/pair', { body: { code, name: "Ana's phone" } });
    expect(headers['set-cookie']![0]).toMatch(/^__Host-atlas-phone=[\w-]{43}; Path=\/; Max-Age=5184000; Secure; HttpOnly; SameSite=Strict$/);
    expect(await status()).toMatchObject({ waitingUntil: null, devices: [{ name: "Ana's phone", workspace: desk.app.ctx.info.workspace }] });
    expect(JSON.stringify(await status())).not.toMatch(/hash|token/);
    // Used.
    expect(await ask('POST', '/api/pair', { body: { code, name: 'B' } })).toMatchObject({ status: 403, code: 'wrong_code' });
    expect((await status()).devices).toHaveLength(1);
  });

  it('refuses a code after five minutes, one that was replaced, and one that was taken back', async () => {
    const old = await newCode();
    now += 5 * 60_000;
    expect((await ask('POST', '/api/pair', { body: { code: old } })).code).toBe('wrong_code');
    const first = await newCode();
    await newCode();
    expect((await ask('POST', '/api/pair', { body: { code: first } })).code).toBe('wrong_code');
    const last = await newCode();
    await desk.api('DELETE', '/api/phone/code');
    expect((await ask('POST', '/api/pair', { body: { code: last } })).code).toBe('wrong_code');
    expect((await status()).devices).toEqual([]);
  });

  it('closes after wrong guesses, and then slows everybody down', async () => {
    const code = await newCode();
    // One letter off. The last one of the code itself is left out, or a guess would be right now and then.
    const last = [...'012345'].filter((one) => !code.endsWith(one)).slice(0, 5);
    for (const one of last) expect((await ask('POST', '/api/pair', { body: { code: `${code.slice(0, -1)}${one}` } })).status).toBe(403);
    expect((await status()).waitingUntil).toBeNull();
    expect((await ask('POST', '/api/pair', { body: { code } })).status).toBe(403);
    for (let i = 0; i < 14; i++) await ask('POST', '/api/pair', { body: { code: 'x' } });
    expect((await ask('POST', '/api/pair', { body: { code: await newCode() } })).status).toBe(429);
    expect((await status()).devices).toEqual([]);
  });

  it('takes no code from an address, from another website, or in a large request', async () => {
    const code = await newCode();
    expect((await ask('GET', `/pair?code=${code}`)).headers['set-cookie']).toBeUndefined();
    expect((await ask('GET', `/api/pair?code=${code}`)).status).toBe(401);
    expect((await ask('POST', '/api/pair', { body: { code }, headers: { origin: 'https://evil.example' } })).status).toBe(403);
    expect((await ask('POST', '/api/pair', { body: { code }, headers: { 'x-atlas': undefined } })).status).toBe(403);
    expect((await ask('POST', '/api/pair', { body: { code, name: 'x'.repeat(3000) } })).status).toBe(413);
    // None of these used it up.
    expect((await ask('POST', '/api/pair', { body: { code } })).status).toBe(200);
  });

  it('shows a page that takes the code out of the address bar', async () => {
    const page = await ask('GET', '/pair');
    expect(page.text).toContain('Connect this phone');
    expect(page.headers['content-security-policy']).toContain("script-src 'self'");
    expect((await ask('GET', '/door.js')).text).toContain("history.replaceState(null, '', '/pair')");
  });
});

describe('who may come in', () => {
  let cookie: string;
  beforeEach(async () => {
    await turn(true);
    cookie = await connect();
  });

  it('is only a phone with its token', async () => {
    expect((await ask('GET', '/api/vault', { cookie })).status).toBe(200);
    const token = cookie.split('=')[1]!;
    for (const wrong of [undefined, '', 'atlas=1', `atlas-phone=${token}`, `${cookie}x`, cookie.slice(0, -1), `__Host-atlas-phone=${'A'.repeat(43)}`, `__Host-atlas-phone=${(await fs.readFile(nodePath.join(config, 'phone', 'access.json'), 'utf8')).match(/[\da-f]{64}/)![0]}`]) {
      for (const path of ['/api/vault', '/api/notes/Sales/Calls.md', '/api/events', '/api/files/Files/a.png', '/assets/x.js', '/client/main.tsx']) expect((await ask('GET', path, { cookie: wrong })).status, `${path} with ${wrong}`).toBe(401);
      expect((await ask('POST', '/api/notes', { cookie: wrong, body: { path: 'B.md' } })).status).toBe(401);
    }
    // A token in an address or in another header is no token.
    expect((await ask('GET', `/api/vault?token=${token}`, { headers: { authorization: `Bearer ${token}` } })).status).toBe(401);
  });

  it('is told apart from strangers before a page of the app is sent', async () => {
    for (const path of ['/', '/today', '/note/Sales/Calls.md']) expect((await ask('GET', path)).text).toContain('Connect this phone');
    expect((await ask('GET', '/note/Sales/Calls.md')).text).not.toContain('atlas-workspace');
  });

  it('is nobody who was removed, and an open connection is cut', async () => {
    const { home, devices } = await status();
    const ca = await fs.readFile(nodePath.join(config, 'phone', 'cert.pem'));
    const { hostname, port } = new URL(home!);
    let heard = '';
    const ended = new Promise<void>((resolve, reject) => {
      const request = https.get({ hostname, port, path: '/api/events', ca, headers: { cookie } }, (res) => {
        res.on('data', (text) => (heard += text));
        res.on('close', resolve);
        res.on('error', () => {});
      });
      request.on('error', reject);
    });
    await eventually(() => expect(heard).toContain('hello'));
    expect((await desk.api('DELETE', `/api/phone/devices/${devices[0]!.id}`)).status).toBe(200);
    await ended;
    expect((await ask('GET', '/api/vault', { cookie })).status).toBe(401);
    expect((await desk.api('DELETE', `/api/phone/devices/${devices[0]!.id}`)).status).toBe(404);
    expect(await fs.readFile(nodePath.join(config, 'phone', 'access.json'), 'utf8')).not.toContain(devices[0]!.id);
  });

  it('is nobody who stayed away for 60 days', async () => {
    now += 59 * 24 * 60 * 60_000;
    expect((await ask('GET', '/api/vault', { cookie })).status).toBe(200);
    now += 60 * 24 * 60 * 60_000;
    expect((await ask('GET', '/api/vault', { cookie })).status).toBe(401);
  });

  it('refuses other host names and other websites, also with the cookie', async () => {
    const { home } = await status();
    const { port } = new URL(home!);
    for (const host of ['evil.example', `evil.example:${port}`, `localhost:${port}`, '127.0.0.1', `192.168.1.1:${port}`]) expect((await ask('GET', '/api/vault', { cookie, headers: { host } })).status, host).toBe(403);
    for (const origin of ['https://evil.example', 'null', desk.app.url, home!.replace('https', 'http'), `${home}.evil.example`]) expect((await ask('GET', '/api/vault', { cookie, headers: { origin } })).status, origin).toBe(403);
    for (const site of ['cross-site', 'same-site']) expect((await ask('GET', '/api/vault', { cookie, headers: { 'sec-fetch-site': site } })).status).toBe(403);
    expect((await ask('POST', '/api/notes', { cookie, body: { path: 'B.md' }, headers: { 'x-atlas': undefined } })).status).toBe(403);
    expect((await ask('POST', '//x/api/notes', { cookie, body: { path: 'B.md' }, headers: { origin: 'https://evil.example' } })).status).toBe(403);
    const { headers } = await ask('OPTIONS', '/api/notes', { cookie, headers: { origin: home!, 'access-control-request-method': 'POST' } });
    expect(Object.keys(headers).filter((name) => name.startsWith('access-control'))).toEqual([]);
  });

  it('does not open the first way in, which stays on this computer', async () => {
    // The page on this computer knows no cookie, and the cookie opens nothing there.
    expect((await fetch(`${desk.app.url}/api/pair`, { method: 'POST', headers: { 'x-atlas': '1', 'x-atlas-workspace': desk.app.ctx.info.workspace, cookie } })).status).toBe(404);
  });
});

describe('what a phone may do', () => {
  let cookie: string;
  beforeEach(async () => {
    await turn(true);
    cookie = await connect();
  });

  it('is read, write and tick', async () => {
    const { text } = await ask('GET', '/api/vault', { cookie });
    expect(JSON.parse(text)).toMatchObject({ vault: { path: '', firstRun: false }, notes: [{ path: 'Sales/Calls.md' }] });
    expect(text).not.toContain(desk.root);
    const made = await ask('POST', '/api/notes', { cookie, body: { path: 'Inbox/From the phone.md', content: 'Words' } });
    const { rev } = JSON.parse(made.text);
    expect((await ask('PUT', '/api/notes/Inbox/From%20the%20phone.md', { cookie, body: { content: 'More', baseRev: rev } })).status).toBe(200);
    expect(await fs.readFile(desk.at('Business/Inbox/From the phone.md'), 'utf8')).toBe('More');
    expect((await ask('POST', '/api/tasks', { cookie, body: { path: 'Sales/Calls.md', line: 1, text: 'Ring Ana', done: true } })).status).toBe(200);
    expect((await ask('POST', '/api/daily', { cookie, body: { day: '2026-03-04' } })).status).toBe(200);
    expect((await ask('POST', '/api/import', { cookie, body: { notes: [{ path: 'Inbox/A.md', content: 'x' }] } })).status).toBe(200);
    expect((await ask('GET', '/api/search?q=Ana', { cookie })).status).toBe(200);
    expect((await ask('GET', '/api/files/Files/a.png', { cookie })).status).toBe(200);
    expect((await ask('GET', '/api/tidy', { cookie })).status).toBe(200);
    expect((await ask('PUT', '/api/looking', { cookie, body: { looking: false } })).status).toBe(200);
  });

  it('is nothing else, whatever Atlas can do on this computer', async () => {
    const id = desk.app.ctx.info.workspace;
    const forbidden: [string, string][] = [
      ['PUT', '/api/settings'], ['GET', '/api/settings'], ['GET', '/api/setup'], ['POST', '/api/setup'],
      ['GET', '/api/workspaces'], ['POST', '/api/workspaces'], ['PUT', `/api/workspaces/${id}`], ['DELETE', `/api/workspaces/${id}`], ['POST', `/api/workspaces/${id}/open`],
      ['GET', '/api/skills'], ['GET', '/api/skills/x'], ['GET', '/api/claude'], ['GET', '/api/runs'], ['POST', '/api/runs'], ['POST', '/api/runs/x/stop'], ['POST', '/api/runs/x/approve'], ['POST', '/api/runs/x/reject'], ['POST', '/api/runs/x/undo'], ['GET', '/api/ask/open'], ['POST', '/api/talk'], ['POST', '/api/talk/ready'], ['DELETE', '/api/talk'], ['GET', '/api/sources'], ['PUT', '/api/sources/notion'], ['POST', '/api/sources/notion/learn'], ['POST', '/api/sources/drive/forget'],
      ['GET', '/api/plugins'], ['GET', '/api/plugins/setup'], ['GET', '/api/plugins/frame'], ['POST', '/api/plugins'], ['PUT', '/api/plugins/x'], ['DELETE', '/api/plugins/x'], ['GET', '/api/plugins/x/code'], ['GET', '/api/plugins/x/data'], ['PUT', '/api/plugins/x/data'], ['POST', '/api/plugins/x/save'], ['POST', '/api/plugins/restore'],
      ['GET', '/api/phone'], ['PUT', '/api/phone/access'], ['PUT', '/api/phone/reminders'], ['GET', '/api/phone/calendar'], ['POST', '/api/phone/code'], ['DELETE', '/api/phone/code'], ['DELETE', '/api/phone/devices/x'],
      ['DELETE', '/api/notes/Sales/Calls.md'], ['POST', '/api/restore'], ['POST', '/api/trash'], ['POST', '/api/move'], ['POST', '/api/folders'], ['DELETE', '/api/folders/Sales'], ['POST', '/api/files?name=a.png'], ['POST', '/api/tidy'],
    ];
    for (const [method, path] of forbidden) expect([404, 405], `${method} ${path}`).toContain((await ask(method, path, { cookie, ...(method === 'GET' ? {} : { body: {} }) })).status);
    expect(await fs.readFile(desk.at('Business/Sales/Calls.md'), 'utf8')).toContain('Ring Ana');
    expect((await ask('PUT', '/api/settings', { cookie, body: {} })).text).toContain('This works only on your computer.');
    // The same list on this computer: every one of these is a real route, so the test cannot go stale without a word.
    for (const [method, path] of forbidden) {
      const { body } = await desk.api(method, path.replace(id, 'nobody'), method === 'GET' ? undefined : {}).catch(() => ({ body: null }));
      expect(body?.error?.message ?? '', `${method} ${path}`).not.toMatch(/^Nothing at|does not work for/);
    }
  });

  it('does not reach a forbidden route by another spelling', async () => {
    for (const path of ['/api//settings', '/api/notes/../settings', '/api/notes/%2e%2e/settings', '/api/./workspaces', '//x/api/workspaces', '/api/workspaces/', '/api/workspaces?x=/api/notes/a.md', '/api/%77orkspaces', '/api/vault/../phone', '/api/phone;x']) {
      expect([400, 404, 405], path).toContain((await ask('GET', path, { cookie })).status);
    }
  });

  it('stays inside the notes', async () => {
    for (const path of ['..%2Fsecret.md', '%2e%2e%2fPrivate%2fDiary.md', '%2Fetc%2Fpasswd', '.atlas/settings.json', '.atlas%2Fsettings.json', 'a%00.md', 'C:%5Cx.md', '..%5Cx.md'])
      for (const kind of ['notes', 'files']) expect([400, 403, 404], `${kind}/${path}`).toContain((await ask('GET', `/api/${kind}/${path}`, { cookie })).status);
    for (const path of ['../x.md', '.atlas/x.md', '/tmp/x.md', 'x.txt', '.git/x.md']) expect((await ask('POST', '/api/notes', { cookie, body: { path, content: 'x' } })).status, path).toBe(400);
  });

  it('has the usual limits of size', async () => {
    expect((await ask('POST', '/api/notes', { cookie, body: { path: 'A.md', content: 'x'.repeat(11 * 1024 * 1024) } }).catch(() => ({ status: 413 }))).status).toBe(413);
  });

  it('hears about notes, but not about other workspaces, drafts or phones', async () => {
    const { home } = await status();
    const { hostname, port } = new URL(home!);
    let heard = '';
    const request = https.get({ hostname, port, path: '/api/events', ca: await fs.readFile(nodePath.join(config, 'phone', 'cert.pem')), headers: { cookie } }, (res) => void res.on('data', (text) => (heard += text)).on('error', () => {}));
    request.on('error', () => {});
    await eventually(() => expect(heard).toContain('hello'));
    const { events } = desk.app.ctx;
    events.send({ type: 'plugins', plugins: [] });
    await desk.api('POST', '/api/workspaces', { name: 'Secret name', kind: 'personal', folder: desk.at('Private') });
    await desk.api('POST', '/api/phone/code');
    await desk.api('POST', '/api/notes', { path: 'Inbox/Last.md', content: 'x' });
    await eventually(() => expect(heard).toContain('Last.md'));
    expect([...heard.matchAll(/"type":"(\w+)"/g)].map(([, type]) => type).filter((type) => type !== 'notes')).toEqual(['hello']);
    expect(heard).not.toContain('Secret name');
    request.destroy();
  });
});

describe('while another workspace is open', () => {
  it('a phone sees a calm page and nothing of the other one', async () => {
    await turn(true);
    const cookie = await connect();
    const first = desk.app.ctx.info.workspace;
    const code = await newCode();
    await desk.api('POST', '/api/workspaces', { name: 'Private', kind: 'personal', folder: desk.at('Private') });
    await desk.open('Private');
    const page = await ask('GET', '/note/Diary.md', { cookie });
    expect(page.text).toContain('Another workspace is open');
    expect(page.text).not.toMatch(/Private|atlas-workspace/);
    for (const workspace of [first, desk.app.ctx.info.workspace, undefined]) {
      expect(await ask('GET', '/api/vault', { cookie, headers: { 'x-atlas-workspace': workspace } })).toMatchObject({ status: 409, code: 'other_workspace' });
      expect((await ask('GET', '/api/notes/Diary.md', { cookie, headers: { 'x-atlas-workspace': workspace } })).text).not.toContain('private words');
      expect((await ask('POST', '/api/notes', { cookie, body: { path: 'B.md' }, headers: { 'x-atlas-workspace': workspace } })).status).toBe(409);
    }
    // A code from before the switch opens neither of them.
    expect((await ask('POST', '/api/pair', { body: { code } })).status).toBe(403);
    await desk.open('Business');
    expect((await ask('GET', '/api/vault', { cookie })).status).toBe(200);
  });

  it('a workspace that leaves the list takes its phones along', async () => {
    await turn(true);
    await desk.api('POST', '/api/workspaces', { name: 'Private', kind: 'personal', folder: desk.at('Private') });
    const id = desk.app.ctx.info.workspace;
    await connect();
    await desk.open('Private');
    await desk.api('DELETE', `/api/workspaces/${id}`);
    await eventually(async () => expect((await status()).devices).toEqual([]));
  });
});
