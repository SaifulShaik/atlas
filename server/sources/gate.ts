import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isDeepStrictEqual } from 'node:util';

/** One call to a connector, written by Atlas. Claude may make exactly this one and no other. */
export interface Call {
  tool: string;
  input: Record<string, unknown>;
}

/** Looks at what a connector answered. Returns what Claude gets to see of it, and calls it may make next. */
export type OnResult = (call: Call, output: unknown) => { show: string; next?: Call[] };

const EVENTS = ['PreToolUse', 'PostToolUse', 'PostToolUseFailure'];
const MAX_BODY = 32 * 1024 * 1024;
/** After this many wrong calls Claude is not going to find the right one. */
const MAX_REFUSED = 8;
/** A connector may fail once by accident. */
const MAX_TRIES = 2;

interface Planned {
  call: Call;
  tries: number;
  done: boolean;
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    if ((size += part.length) > MAX_BODY) throw new Error('too long');
    parts.push(part);
  }
  const body: unknown = JSON.parse(Buffer.concat(parts).toString('utf8'));
  if (!body || typeof body !== 'object') throw new Error('no object');
  return body as Record<string, unknown>;
}

/**
 * Stands between Claude Code and the connectors. Claude Code asks here before each tool call and shows each result here
 * before Claude sees it. Atlas wrote every allowed call itself, so nothing that stands on a page can lead to another one.
 *
 * It listens on this computer only, on a free port and under an address nobody can guess. When it does not answer,
 * Claude Code refuses the call ("onFailure": "block").
 */
export class Gate {
  readonly #plan: Planned[];
  readonly #onResult: OnResult;
  readonly #secret = randomBytes(24).toString('hex');
  /** Calls on their way, by the id Claude Code gives them. */
  readonly #running = new Map<string, Planned>();
  readonly #server: Server;
  #refused = 0;
  /** Called when Claude has to be stopped. */
  onBroken: () => void = () => {};

  private constructor(plan: Call[], onResult: OnResult) {
    this.#plan = plan.map((call) => ({ call, tries: 0, done: false }));
    this.#onResult = onResult;
    this.#server = createServer((req, res) => {
      const known = Buffer.from(`/${this.#secret}`);
      const asked = Buffer.from(req.url ?? '');
      if (req.method !== 'POST' || asked.length !== known.length || !timingSafeEqual(asked, known)) {
        req.resume();
        res.writeHead(404).end();
        return;
      }
      readBody(req).then(
        (event) => {
          const answer = this.#hear(event);
          res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
        },
        // An answer without 2xx counts as a failed hook, and a failed hook blocks the call.
        () => res.writeHead(400).end(),
      );
    });
  }

  static async open(plan: Call[], onResult: OnResult): Promise<Gate> {
    const gate = new Gate(plan, onResult);
    await new Promise<void>((resolve, reject) => {
      gate.#server.once('error', reject);
      gate.#server.listen(0, '127.0.0.1', resolve);
    });
    return gate;
  }

  /** Whether every planned call was made and answered. */
  get done(): boolean {
    return this.#plan.every(({ done }) => done);
  }

  /** Settings for Claude Code that send every tool call through here. */
  settings(): object {
    const url = `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}/${this.#secret}`;
    const hook = [{ matcher: '*', hooks: [{ type: 'http', url, timeout: 30, onFailure: 'block' }] }];
    return { hooks: Object.fromEntries(EVENTS.map((name) => [name, hook])) };
  }

  close(): void {
    this.#server.close();
    this.#server.closeAllConnections();
  }

  #hear(event: Record<string, unknown>): object {
    const name = event.hook_event_name;
    const say = (more: object): object => ({ hookSpecificOutput: { hookEventName: name, ...more } });
    if (name === 'PreToolUse') {
      const refusal = this.#before(event);
      return say(refusal === null ? { permissionDecision: 'allow' } : { permissionDecision: 'deny', permissionDecisionReason: refusal });
    }
    // How the answer goes back to Atlas, not a connector.
    if (event.tool_name === 'StructuredOutput') return {};
    if (name === 'PostToolUse') {
      const show = this.#after(event);
      return say({ updatedToolOutput: show, updatedMCPToolOutput: show });
    }
    if (name === 'PostToolUseFailure') this.#running.delete(String(event.tool_use_id));
    return {};
  }

  /** Null when the call may go ahead, otherwise why not. */
  #before({ tool_name: tool, tool_input: input, tool_use_id: id }: Record<string, unknown>): string | null {
    if (tool === 'StructuredOutput') return null;
    const open = this.#plan.filter(({ done, tries }) => !done && tries < MAX_TRIES);
    const planned = open.find(({ call }) => call.tool === tool && isDeepStrictEqual(call.input, input));
    if (planned && typeof id === 'string') {
      planned.tries++;
      this.#running.set(id, planned);
      return null;
    }
    if (++this.#refused >= MAX_REFUSED) this.onBroken();
    const next = open[0];
    return next ? `Atlas allows only the calls it named. The next one is ${next.call.tool} with exactly this input: ${JSON.stringify(next.call.input)}` : 'Every call was made already. Give your answer now.';
  }

  #after(event: Record<string, unknown>): string {
    const id = String(event.tool_use_id);
    const planned = this.#running.get(id);
    this.#running.delete(id);
    // Something ran that was never allowed. That must not happen, so nothing goes on after it.
    if (!planned || planned.call.tool !== event.tool_name || !isDeepStrictEqual(planned.call.input, event.tool_input)) {
      this.onBroken();
      return '';
    }
    planned.done = true;
    const { show, next = [] } = this.#onResult(planned.call, event.tool_response);
    this.#plan.push(...next.map((call) => ({ call, tries: 0, done: false })));
    return show;
  }
}
