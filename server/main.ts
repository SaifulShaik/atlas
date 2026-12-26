import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import nodePath from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { VaultInfo } from '../shared/types.ts';
import type { Core, Ctx } from './context.ts';
import { makeDemoVault } from './demo.ts';
import { Events } from './events.ts';
import { checkRequest, securityHeaders } from './guard.ts';
import { HttpError, notFound, readBody, readJson, sendJson, type Req } from './http.ts';
import { Notebook } from './notebook.ts';
import { PluginHost } from './plugins.ts';
import { PROJECT } from './project.ts';
import { makeRouter } from './routes/index.ts';
import { RunQueue } from './runs.ts';
import { SettingsStore } from './settings.ts';
import { SkillLibrary } from './skills.ts';
import { sendStatic } from './static.ts';
import { Vault } from './vault.ts';
import { watchVault } from './watch.ts';
import { idOf } from './workspaces/list.ts';

export { PROJECT };

export interface StartOptions {
  vaultDir: string;
  /** 0 picks a free port. */
  port?: number;
  dev?: boolean;
  demo?: boolean;
  /** Turn off to skip reporting unexpected errors, for tests. */
  log?: (message: string) => void;
}

export interface Running {
  url: string;
  port: number;
  ctx: Ctx;
  close: () => Promise<void>;
}

export async function start(options: StartOptions): Promise<Running> {
  const { dev = false, demo = false, log = (message) => console.error(message) } = options;
  const packageFile = await fs.readFile(nodePath.join(PROJECT, 'package.json'), 'utf8');
  const vault = await Vault.open(options.vaultDir);
  const settings = await SettingsStore.open(vault);
  const notebook = new Notebook(vault, () => settings.value);
  const events = new Events();
  const info: VaultInfo = {
    name: settings.value.name,
    path: vault.root.replace(os.homedir(), '~'),
    version: (JSON.parse(packageFile) as { version: string }).version,
    firstRun: false,
    demo,
    workspace: demo ? 'demo' : idOf(vault.root),
    kind: 'business',
  };
  const core: Core = { info, vault, settings, notebook, events };
  await notebook.rescan();
  // Folders without notes can be a vault somebody emptied on purpose. Nothing at all means set-up never finished.
  info.firstRun = notebook.size === 0 && (settings.fresh || notebook.folders.length === 0);
  notebook.onChange((change) => events.send({ type: 'notes', ...change, folders: notebook.folders }));

  const skills = await SkillLibrary.open(core);
  const runs = await RunQueue.open(core, skills);
  const plugins = await PluginHost.open(core);
  const ctx: Ctx = { ...core, skills, runs, plugins };
  const router = makeRouter();

  let port = options.port ?? 0;
  let page: (req: http.IncomingMessage, res: http.ServerResponse) => unknown = (req, res) =>
    sendStatic(nodePath.join(PROJECT, 'dist/client'), req, res);

  const server = http.createServer(async (req, res) => {
    try {
      securityHeaders(res, { dev, remoteImages: settings.value.remoteImages });
      checkRequest(req, port);
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'wrong_method', 'Only GET works here.');
        await page(req, res);
        return;
      }
      const match = router.match(req.method ?? 'GET', url.pathname);
      if (match === 'wrong-method') throw new HttpError(405, 'wrong_method', `${req.method} does not work for ${url.pathname}.`);
      if (!match) throw notFound(`Nothing at ${url.pathname}.`);
      const request: Req = {
        raw: req,
        method: req.method ?? 'GET',
        url,
        params: match.params,
        json: () => readJson(req),
        bytes: (limit) => readBody(req, limit),
      };
      const value = await match.handler(request, res, ctx);
      if (!res.headersSent && !res.writableEnded) sendJson(res, 200, value);
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (error instanceof HttpError) {
        sendJson(res, error.status, { error: { code: error.code, message: error.message, details: error.details } });
        return;
      }
      log(error instanceof Error ? (error.stack ?? error.message) : String(error));
      const code = (error as NodeJS.ErrnoException | null)?.code;
      const message =
        code === 'EACCES' || code === 'EPERM'
          ? 'Atlas is not allowed to change that file. Check its permissions.'
          : code === 'ENOSPC'
            ? 'The disk is full, so nothing was saved.'
            : 'Something went wrong on the Atlas side. The details are in the terminal.';
      sendJson(res, 500, { error: { code: 'internal', message } });
    }
  });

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
    page = (req, res) => {
      vite.middlewares(req, res, async () => {
        const html = await fs.readFile(nodePath.join(PROJECT, 'index.html'), 'utf8');
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.end(await vite.transformIndexHtml(req.url ?? '/', html));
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
  });
  const stopWatching = watchVault(vault, () => notebook.rescan(), events);

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    ctx,
    close: async () => {
      stopWatching();
      events.close();
      await runs.close();
      skills.close();
      plugins.close();
      await closeDev?.();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

const HELP = `
  atlas [folder]        Open a folder of Markdown notes. The default is ~/Atlas.
  atlas --demo          Look around a sample company. Nothing you change is kept.

  --port <number>       Use another port. The default is 4317.
  --no-open             Do not open the browser.
  --version             Print the version.
`;

const expand = (dir: string): string => nodePath.resolve(dir.replace(/^~(?=$|[/\\])/, os.homedir()));

function openBrowser(url: string): void {
  const [command, ...args] =
    process.platform === 'darwin' ? ['open', url] : process.platform === 'win32' ? ['cmd', '/c', 'start', '', url] : ['xdg-open', url];
  execFile(command!, args, () => {});
}

export async function cli(argv = process.argv.slice(2)): Promise<void> {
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
  const vaultDir = demoDir ?? expand(positionals[0] ?? process.env.ATLAS_VAULT ?? '~/Atlas');
  const wanted = Number(values.port ?? process.env.PORT ?? 4317);
  if (!Number.isInteger(wanted) || wanted < 0 || wanted > 65535) throw new Error('--port needs a number from 0 to 65535.');

  let running: Running | null = null;
  for (let port = wanted; !running; port++) {
    try {
      running = await start({ vaultDir, port, dev: values.dev, demo: values.demo });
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
