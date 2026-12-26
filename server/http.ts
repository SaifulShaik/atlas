import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Ctx } from './context.ts';

/** An error whose message is safe and useful to show to people. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string): HttpError => new HttpError(400, 'bad_request', message);
export const notFound = (message: string): HttpError => new HttpError(404, 'not_found', message);
export const conflict = (code: string, message: string, details?: unknown): HttpError =>
  new HttpError(409, code, message, details);

export interface Req {
  raw: IncomingMessage;
  method: string;
  url: URL;
  /** Values for ":name" parts of the route, already decoded. "*" holds the rest of the path. */
  params: Record<string, string>;
  /** Parses the JSON body. */
  json: <T>() => Promise<T>;
  /** Reads the raw body, up to `limit` bytes. */
  bytes: (limit?: number) => Promise<Buffer>;
}

/** Return a value to send it as JSON, or write to `res` yourself and return nothing. */
export type Handler = (req: Req, res: ServerResponse, ctx: Ctx) => unknown;

interface Route {
  method: string;
  /** As it was written: "/api/notes/*". */
  path: string;
  pattern: RegExp;
  names: string[];
  handler: Handler;
}

export class Router {
  readonly #routes: Route[] = [];

  #add(method: string, path: string, handler: Handler): this {
    const names: string[] = [];
    const source = path.replace(/:(\w+)|\*/g, (part, name?: string) => {
      names.push(name ?? '*');
      return part === '*' ? '(.+)' : '([^/]+)';
    });
    this.#routes.push({ method, path, pattern: new RegExp(`^${source}$`), names, handler });
    return this;
  }

  get = (path: string, handler: Handler): this => this.#add('GET', path, handler);
  post = (path: string, handler: Handler): this => this.#add('POST', path, handler);
  put = (path: string, handler: Handler): this => this.#add('PUT', path, handler);
  delete = (path: string, handler: Handler): this => this.#add('DELETE', path, handler);

  /** A router that knows these routes, such as "GET /api/notes/*", and nothing else. */
  only(names: string[]): Router {
    const few = new Router();
    for (const name of names) {
      const route = this.#routes.find(({ method, path }) => `${method} ${path}` === name);
      if (!route) throw new Error(`There is no route "${name}".`);
      few.#routes.push(route);
    }
    return few;
  }

  match(method: string, pathname: string): { handler: Handler; params: Record<string, string> } | 'wrong-method' | null {
    let known = false;
    for (const route of this.#routes) {
      const found = route.pattern.exec(pathname);
      if (!found) continue;
      known = true;
      if (route.method !== method) continue;
      const params: Record<string, string> = {};
      route.names.forEach((name, i) => {
        try {
          params[name] = decodeURIComponent(found[i + 1]!);
        } catch {
          throw badRequest('The address contains characters that cannot be read.');
        }
      });
      return { handler: route.handler, params };
    }
    return known ? 'wrong-method' : null;
  }
}

const MB = 1024 * 1024;

export async function readBody(req: IncomingMessage, limit = 10 * MB): Promise<Buffer> {
  const tooBig = (): HttpError => new HttpError(413, 'too_big', `That is larger than ${limit < MB ? `${Math.ceil(limit / 1024)} KB` : `${Math.round(limit / MB)} MB`}.`);
  if (Number(req.headers['content-length'] ?? 0) > limit) throw tooBig();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw tooBig();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function readJson<T>(req: IncomingMessage, limit?: number): Promise<T> {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
    throw new HttpError(415, 'not_json', 'Send the request as JSON.');
  }
  const body = await readBody(req, limit);
  try {
    const value: unknown = JSON.parse(body.toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
    return value as T;
  } catch {
    throw badRequest('The request is not valid JSON.');
  }
}

export function sendJson(res: ServerResponse, status: number, value: unknown): void {
  const body = Buffer.from(JSON.stringify(value ?? { ok: true }));
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
  });
  res.end(body);
}
