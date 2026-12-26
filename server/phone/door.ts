import type { IncomingMessage, ServerResponse } from 'node:http';
import https from 'node:https';
import nodePath from 'node:path';
import type { Socket } from 'node:net';
import type { Bootstrap, PhoneAccess, ServerEvent } from '../../shared/types.ts';
import { answerFor, type Way } from '../answer.ts';
import type { Ctx } from '../context.ts';
import { checkOrigin, otherWorkspace } from '../guard.ts';
import { badRequest, conflict, HttpError, notFound, readJson, sendJson, type Router } from '../http.ts';
import type { Workspaces } from '../workspaces.ts';
import { findAddress, mayListen } from './address.ts';
import { getCertificate } from './certificate.ts';
import { Devices, DAYS_UNUSED, type Device } from './devices.ts';
import { CONNECT, DOOR_CSS, DOOR_JS, WAIT } from './page.ts';
import { PairingCode } from './pairing.ts';

export const PORT = 4337;

/**
 * Everything a phone may ask. What is not here does not exist for it, also when it is added to Atlas later.
 * Nothing in here changes settings, workspaces, skills, plugins or phones, moves files or empties anything.
 */
export const ALLOWED = [
  'PUT /api/looking',
  'GET /api/notes/*',
  'PUT /api/notes/*',
  'POST /api/notes',
  'POST /api/import',
  'POST /api/tasks',
  'POST /api/daily',
  'GET /api/files/*',
  'GET /api/search',
  // Only which hints somebody has put away. The view of defects needs it.
  'GET /api/tidy',
];
const HEARS = new Set<ServerEvent['type']>(['hello', 'notes', 'settings', 'closed']);

/** What a browser fetches without a cookie: icons and the file that describes the app. The same for everybody who has Atlas. */
const PUBLIC = new Set(['/icon.svg', '/icon-192.png', '/icon-512.png', '/app.webmanifest']);

const COOKIE = '__Host-atlas-phone';
const tokenOf = (req: IncomingMessage): string | undefined => new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{43})(?:;|$)`).exec(req.headers.cookie ?? '')?.[1];
const cookieFor = (token: string): string => `${COOKIE}=${token}; Path=/; Max-Age=${DAYS_UNUSED * 24 * 60 * 60}; Secure; HttpOnly; SameSite=Strict`;

const OTHER_NETWORK = 'This computer is in another network now, or has a new address there. The way in for phones is closed until you open it here.';
const NO_NETWORK = 'Atlas found no home or office network. Connect to the Wi-Fi, and switch off a VPN if one is on.';

const plain = (error: unknown): string => {
  if ((error as NodeJS.ErrnoException | null)?.code === 'EADDRINUSE') return `Port ${PORT} is in use, maybe by another Atlas on this computer.`;
  return error instanceof Error ? error.message : String(error);
};

export interface DoorOptions {
  /** Folder for the key and the list of phones. */
  dir: string;
  tell: () => void;
  log: (message: string) => void;
  now?: () => number;
  port?: number;
  /** Tests stand in for the network and for openssl. */
  address?: () => Promise<string | null>;
  openssl?: () => Promise<string | null>;
  /** Asks to be told when the network changes. */
  follow?: (on: boolean) => void;
}

/**
 * The second way into Atlas, for phones in the same network. It has nothing in common with the first one but the notes:
 * its own server on one private address, with encryption, and only for phones that were connected here before.
 */
export class PhoneDoor {
  readonly #options: DoorOptions;
  readonly #devices: Devices;
  readonly #code: PairingCode;
  /** Connections of each phone, to cut them when it is removed. */
  readonly #lines = new Map<string, Set<Socket>>();
  #way: Pick<Way, 'desk' | 'router' | 'dev' | 'page'> | null = null;
  #open: { server: https.Server; address: string; home: string; fingerprint: string } | null = null;
  #problem: string | null = null;
  #turn: Promise<unknown> = Promise.resolve();

  private constructor(options: DoorOptions, devices: Devices) {
    this.#options = options;
    this.#devices = devices;
    this.#code = new PairingCode(options.now);
  }

  static async open(options: DoorOptions): Promise<PhoneDoor> {
    return new PhoneDoor(options, await Devices.open(nodePath.join(options.dir, 'access.json'), options.now));
  }

  /** From here on it can open. It does so by itself only where it was open before: at the same address. */
  serve({ desk, router, dev, page }: { desk: Workspaces; router: Router; dev: boolean; page: Way['page'] }): Promise<void> {
    const few = router
      .only(ALLOWED)
      // Where the folder is on this computer is not for the phone. And setting up a workspace is not either.
      .get('/api/vault', (_req, _res, { info, settings, notebook }): Bootstrap => ({ vault: { ...info, path: '', firstRun: false }, settings: settings.value, notes: notebook.list(), folders: notebook.folders }))
      .get('/api/events', (_req, res, { events }) => events.connect(res, ({ type }) => HEARS.has(type)));
    this.#way = { desk, router: few, dev, page };
    this.#follow();
    return this.look();
  }

  status(): PhoneAccess {
    const open = this.#open;
    return {
      on: this.#devices.address !== null,
      home: open?.home ?? null,
      fingerprint: open?.fingerprint ?? null,
      problem: this.#problem,
      waitingUntil: this.#code.waiting?.until ?? null,
      devices: this.#devices.all.map(({ id, name, workspace, added, seen }) => ({ id, name, workspace, added, seen })),
    };
  }

  /** The switch. On means: here, in the network of this moment. */
  async switch(ctx: Ctx, on: unknown): Promise<void> {
    if (typeof on !== 'boolean') throw badRequest('Say true or false.');
    if (on && ctx.info.demo) throw conflict('demo', 'This is a sample company. Open your own workspace to use it on the phone.');
    await this.#next(async () => {
      await this.#shut();
      this.#problem = null;
      if (!on) return this.#devices.setAddress(null);
      try {
        const address = await this.#find();
        if (!address) throw new Error(NO_NETWORK);
        await this.#listen(address);
        await this.#devices.setAddress(address);
      } catch (error) {
        await this.#shut();
        await this.#devices.setAddress(null);
        throw conflict('closed', plain(error));
      }
    }).finally(() => this.#follow());
    this.#options.tell();
  }

  /** Sees if the address is still the one it was opened for. Closes when not, and opens again when the computer is back. */
  look(): Promise<void> {
    return this.#next(async () => {
      const wanted = this.#devices.address;
      if (wanted === null || !this.#way || this.#way.desk.ctx.info.demo) return;
      const address = await this.#find().catch(() => null);
      if (address === wanted && this.#open) return;
      const before = this.#problem;
      try {
        await this.#shut();
        if (address !== wanted) throw new Error(address ? OTHER_NETWORK : NO_NETWORK);
        await this.#listen(wanted);
        this.#problem = null;
      } catch (error) {
        this.#problem = plain(error);
      }
      if (this.#open || this.#problem !== before) this.#options.tell();
    });
  }

  /** Makes a code for one phone and for the workspace that is open now. */
  newCode(ctx: Ctx): { url: string; until: number } {
    if (!this.#open || ctx.info.demo) throw conflict('closed', 'Phones cannot come in right now, so there is nothing to connect to.');
    const { code, until } = this.#code.make(ctx.info.workspace);
    this.#options.tell();
    return { url: `${this.#open.home}/pair#${code}`, until };
  }

  closeCode(): void {
    if (!this.#code.waiting) return;
    this.#code.close();
    this.#options.tell();
  }

  /** The phone is out at once, also in the middle of something. */
  async remove(id: string): Promise<void> {
    if (!(await this.#cut((device) => device.id === id))) throw notFound('That phone is not on the list any more.');
  }

  /** A workspace that is off the list of this computer is off its phones too. */
  forget = async (workspace: string): Promise<void> => void (await this.#cut((device) => device.workspace === workspace));

  close(): Promise<void> {
    return this.#next(() => this.#shut());
  }

  async #cut(gone: (device: Device) => boolean): Promise<number> {
    const ids = this.#devices.all.filter(gone).map(({ id }) => id);
    // They are forgotten before their lines are cut, so none can come back in between, whatever the disk does.
    const written = this.#devices.remove(gone);
    for (const id of ids) {
      for (const line of this.#lines.get(id) ?? []) line.destroy();
      this.#lines.delete(id);
    }
    this.#options.tell();
    await written;
    return ids.length;
  }

  /** News about the network are wanted as long as the switch is on, also while the door is closed. */
  #follow = (): void => this.#options.follow?.(this.#devices.address !== null);

  #find = (): Promise<string | null> => (this.#options.address ?? findAddress)();

  async #listen(address: string): Promise<void> {
    if (!mayListen(address)) throw new Error('Atlas opens only inside a home or office network, and this address is not in one.');
    const way = this.#way;
    if (!way) throw new Error('Atlas is still starting.');
    // The tools for developers serve more than the app.
    if (way.dev && address !== '127.0.0.1') throw new Error('This does not work while Atlas runs with --dev.');
    const { dir, log, openssl } = this.#options;
    const { key, cert, fingerprint } = await getCertificate(dir, address, { openssl });
    let home = '';
    const server = https.createServer(
      { key, cert, minVersion: 'TLSv1.2', handshakeTimeout: 10_000, headersTimeout: 10_000, requestTimeout: 60_000 },
      answerFor({ ...way, log, otherwise: 'This works only on your computer.', home: () => home, check: (req, res, url, ctx) => this.#check(req, res, url, ctx, home) }),
    );
    server.maxConnections = 100;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      // Naming the address is what keeps every other network out.
      server.listen({ port: this.#options.port ?? PORT, host: address, exclusive: true }, resolve);
    });
    server.on('error', (error) => log(plain(error)));
    const at = server.address() as { address: string; port: number };
    home = `https://${address}:${at.port}`;
    this.#open = { server, address, home, fingerprint };
  }

  async #shut(): Promise<void> {
    this.#code.close();
    this.#lines.clear();
    const open = this.#open;
    if (!open) return;
    this.#open = null;
    const closed = new Promise<void>((resolve) => open.server.close(() => resolve()));
    open.server.closeAllConnections();
    await closed;
  }

  /** Who may come in. Everything that is not clearly allowed ends here. */
  async #check(req: IncomingMessage, res: ServerResponse, url: URL, ctx: Ctx, home: string): Promise<boolean> {
    checkOrigin(req, url.pathname, [home], 'Atlas only answers its own page.');
    const { pathname } = url;
    const reads = req.method === 'GET' || req.method === 'HEAD';
    const isApi = pathname.startsWith('/api/');

    if (reads && pathname === '/door.css') return send(req, res, 'text/css', DOOR_CSS);
    if (reads && pathname === '/door.js') return send(req, res, 'text/javascript', DOOR_JS);
    if (reads && PUBLIC.has(pathname)) return false;
    if (pathname === '/api/pair' && req.method === 'POST') return this.#pair(req, res, ctx);

    const token = tokenOf(req);
    const device = this.#devices.find(token);
    const isPage = reads && !isApi && (!/\.[a-z\d]+$/i.test(pathname) || /\.md$/i.test(pathname));
    if (!device) {
      // Nothing of a stranger is read any further.
      res.shouldKeepAlive = false;
      if (isPage) return send(req, res, 'text/html', CONNECT);
      throw new HttpError(401, 'not_connected', 'This phone is not connected to Atlas.');
    }
    if (device.workspace !== ctx.info.workspace) {
      if (isPage) return send(req, res, 'text/html', WAIT);
      throw otherWorkspace();
    }
    this.#devices.seen(device);
    this.#hold(device.id, req.socket);
    // The phone forgets it 60 days after the last visit, like this computer does.
    if (isPage) res.setHeader('set-cookie', cookieFor(token!));
    return false;
  }

  async #pair(req: IncomingMessage, res: ServerResponse, ctx: Ctx): Promise<boolean> {
    res.shouldKeepAlive = false;
    const { code, name } = await readJson<{ code?: unknown; name?: unknown }>(req, 2048);
    let workspace: string;
    try {
      workspace = this.#code.use(code);
    } catch (error) {
      // The page on this computer shows whether the code still counts.
      this.#options.tell();
      throw error;
    }
    if (workspace !== ctx.info.workspace) throw otherWorkspace();
    const { token } = await this.#devices.add(name, workspace);
    res.setHeader('set-cookie', cookieFor(token));
    sendJson(res, 200, { ok: true });
    this.#options.tell();
    return true;
  }

  #hold(id: string, line: Socket): void {
    const lines = this.#lines.get(id) ?? new Set();
    this.#lines.set(id, lines);
    if (lines.has(line)) return;
    lines.add(line);
    line.once('close', () => lines.delete(line));
  }

  #next<T>(job: () => Promise<T>): Promise<T> {
    const run = this.#turn.then(job);
    this.#turn = run.catch(() => {});
    return run;
  }
}

function send(req: IncomingMessage, res: ServerResponse, type: string, text: string): true {
  const body = Buffer.from(text);
  res.writeHead(200, { 'content-type': `${type}; charset=utf-8`, 'content-length': body.length, 'cache-control': 'no-store' });
  res.end(req.method === 'HEAD' ? undefined : body);
  return true;
}
