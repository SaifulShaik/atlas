import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Ctx } from './context.ts';
import { checkWorkspace, securityHeaders } from './guard.ts';
import { badRequest, HttpError, notFound, readBody, readJson, sendJson, type Req, type Router } from './http.ts';
import type { Workspaces } from './workspaces.ts';

/** One way into Atlas: the page on this computer, or a phone. */
export interface Way {
  desk: Workspaces;
  /** Everything that may be asked on this way. */
  router: Router;
  dev: boolean;
  log: (message: string) => void;
  /** Its own address, such as "http://127.0.0.1:4317". */
  home: () => string;
  /** Turns away who may not come in, by throwing. Returns true when it has given the answer itself. */
  check: (req: IncomingMessage, res: ServerResponse, url: URL, ctx: Ctx) => boolean | Promise<boolean>;
  /** What to say about everything else, instead of naming the route. */
  otherwise?: string;
  /** Sends the app. */
  page: (req: IncomingMessage, res: ServerResponse, ctx: Ctx) => unknown;
}

/** Answers every request of one way, with the same headers, limits and errors everywhere. */
export const answerFor =
  ({ desk, router, dev, log, home, check, otherwise, page }: Way) =>
  async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const { ctx, leave } = desk.enter();
    try {
      securityHeaders(res, { dev, remoteImages: ctx.settings.value.remoteImages });
      if (!URL.canParse(req.url ?? '/', home())) throw badRequest('That address cannot be read.');
      const url = new URL(req.url ?? '/', home());
      if (await check(req, res, url, ctx)) return;
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'wrong_method', 'Only GET works here.');
        await page(req, res, ctx);
        return;
      }
      checkWorkspace(req, url, ctx.info.workspace);
      const match = router.match(req.method ?? 'GET', url.pathname);
      if (match === 'wrong-method') throw new HttpError(405, 'wrong_method', otherwise ?? `${req.method} does not work for ${url.pathname}.`);
      if (!match) throw notFound(otherwise ?? `Nothing at ${url.pathname}.`);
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
    } finally {
      leave();
    }
  };
