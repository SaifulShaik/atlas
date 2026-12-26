import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import nodePath from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { answerFor, type Way } from './answer.ts';
import type { Ctx } from './context.ts';
import { makeDemoVault } from './demo.ts';
import { checkRequest } from './guard.ts';
import { Phone, type PhoneOptions } from './phone/index.ts';
import { openLink } from './phone/link.ts';
import { PROJECT } from './project.ts';
import { makeRouter } from './routes/index.ts';
import { forWorkspace, sendStatic } from './static.ts';
import { Workspaces } from './workspaces.ts';
import { expandHome } from './workspaces/folders.ts';
import { WorkspaceList } from './workspaces/list.ts';

export { PROJECT };

export interface StartOptions {
  /** The folder to open. Null opens the workspace that was open last, or the usual folder. */
  vaultDir: string | null;
  /** The usual folder, for a computer without workspaces. */
  usual?: string;
  /** The workspaces of this computer. Without them the folder stands alone. */
  list?: WorkspaceList;
  /** 0 picks a free port. */
  port?: number;
  dev?: boolean;
  demo?: boolean;
  /** How to reach a phone. Without it nothing is asked of the Mac, and all switches are still off. */
  phone?: PhoneOptions;
  /** Turn off to skip reporting unexpected errors, for tests. */
  log?: (message: string) => void;
}

export interface Running {
  url: string;
  port: number;
  /** What belongs to the workspace that is open now. */
  readonly ctx: Ctx;
  readonly workspaces: Workspaces;
  close: () => Promise<void>;
}

export async function start(options: StartOptions): Promise<Running> {
  const { dev = false, demo = false, list = null, log = (message) => console.error(message) } = options;
  const packageFile = await fs.readFile(nodePath.join(PROJECT, 'package.json'), 'utf8');
  const { version } = JSON.parse(packageFile) as { version: string };
  const desk = await Workspaces.start({ folder: options.vaultDir, usual: options.usual ?? expand(USUAL), list, version, demo, log });
  const phone = await Phone.open(desk, log, options.phone);
  const router = makeRouter(desk, phone);

  let port = options.port ?? 0;
  let page: (...asked: [...Parameters<Way['page']>, phone?: boolean]) => unknown = (req, res, { info }, onPhone) => sendStatic(nodePath.join(PROJECT, 'dist/client'), info.workspace, req, res, onPhone);
  const server = http.createServer(
    answerFor({
      desk,
      router,
      dev,
      log,
      home: () => `http://127.0.0.1:${port}`,
      check: (req, _res, url) => {
        checkRequest(req, url, port);
        return false;
      },
      page: (req, res, ctx) => page(req, res, ctx),
    }),
  );

  let closeDev: (() => Promise<void>) | undefined;
  if (dev) {
    const { createServer } = await import('vite');
    // Tests want a page that stays the same while files change.
    const still = process.env.ATLAS_STILL === '1';
    const vite = await createServer({
      root: PROJECT,
      // Without its own server the live connection uses one fixed port, and two dev servers at once would mix.
      server: { middlewareMode: true, ws: { server }, hmr: still ? false : { server }, watch: still ? null : undefined },
      appType: 'custom',
    });
    closeDev = () => vite.close();
    page = (req, res, { info }, onPhone) => {
      vite.middlewares(req, res, async () => {
        const html = await fs.readFile(nodePath.join(PROJECT, 'index.html'), 'utf8');
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.setHeader('cache-control', 'no-store');
        res.end(await vite.transformIndexHtml(req.url ?? '/', forWorkspace(html, info.workspace, onPhone)));
      });
    };
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      port = (server.address() as { port: number }).port;
      resolve();
    });
  }).catch(async (error: unknown) => {
    await phone.close();
    await desk.close();
    await closeDev?.();
    throw error;
  });
  await phone.door.serve({ desk, router, dev, page: (req, res, ctx) => page(req, res, ctx, true) });

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    workspaces: desk,
    get ctx() {
      return desk.ctx;
    },
    close: async () => {
      await phone.close();
      await desk.close();
      await closeDev?.();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

const HELP = `
  atlas [folder]        Open a folder of Markdown notes. Without one, the last workspace opens, or ~/Atlas.
  atlas --demo          Look around a sample company. Nothing you change is kept.

  --port <number>       Use another port. The default is 4317.
  --no-open             Do not open the browser.
  --version             Print the version.
`;

const USUAL = '~/Atlas';
const expand = (dir: string): string => nodePath.resolve(expandHome(dir));

function openBrowser(url: string): void {
  const [command, ...args] =
    process.platform === 'darwin' ? ['open', url] : process.platform === 'win32' ? ['cmd', '/c', 'start', '', url] : ['xdg-open', url];
  execFile(command!, args, () => {});
}

/** `app` is the line to the Mac app, when that has started this server. */
export async function cli(argv = process.argv.slice(2), app?: Parameters<typeof openLink>[0]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      port: { type: 'string' },
      demo: { type: 'boolean' },
      dev: { type: 'boolean' },
      'no-open': { type: 'boolean' },
      version: { type: 'boolean', short: 'v' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) return console.log(HELP);
  if (values.version) {
    const { version } = JSON.parse(await fs.readFile(nodePath.join(PROJECT, 'package.json'), 'utf8')) as { version: string };
    return console.log(version);
  }
  if (!values.dev && !(await fs.stat(nodePath.join(PROJECT, 'dist/client/index.html')).catch(() => null))) {
    throw new Error('The app is not built yet. Run "npm run build" first.');
  }

  const demoDir = values.demo ? await makeDemoVault(nodePath.join(PROJECT, 'templates/demo')) : null;
  const asked = positionals[0] ?? process.env.ATLAS_VAULT;
  const vaultDir = demoDir ?? (asked ? expand(asked) : null);
  const list = values.demo ? undefined : await WorkspaceList.open();
  const wanted = Number(values.port ?? process.env.PORT ?? 4317);
  if (!Number.isInteger(wanted) || wanted < 0 || wanted > 65535) throw new Error('--port needs a number from 0 to 65535.');

  const phone: PhoneOptions = { link: app ? openLink(app) : null };

  let running: Running | null = null;
  for (let port = wanted; !running; port++) {
    try {
      running = await start({ vaultDir, list, port, dev: values.dev, demo: values.demo, phone });
    } catch (error) {
      const busy = (error as NodeJS.ErrnoException).code === 'EADDRINUSE';
      if (!busy || values.port !== undefined || port > wanted + 20) {
        throw busy ? new Error(`Port ${port} is already in use. Try --port ${port + 1}.`) : error;
      }
    }
  }

  console.log(`\n  Atlas is open at ${running.url}`);
  console.log(values.demo ? '  This is a sample company. Changes are not kept.' : `  Your notes are in ${running.ctx.info.path}`);
  console.log('  Press Ctrl+C to stop.\n');
  if (!values['no-open']) openBrowser(running.url);

  let stopping = false;
  const stop = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    await running.close();
    if (demoDir) await fs.rm(demoDir, { recursive: true, force: true });
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (process.argv[1] && import.meta.url === pathToFileURL(await fs.realpath(process.argv[1]).catch(() => '')).href) {
  cli().catch((error: unknown) => {
    console.error(`\n  ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
