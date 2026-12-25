import type { ServerResponse } from 'node:http';
import type { ServerEvent } from '../shared/types.ts';

/** Pushes live updates to every open window with server-sent events. */
export class Events {
  readonly #open = new Set<ServerResponse>();
  readonly #beat = setInterval(() => this.#write(': still here\n\n'), 25_000).unref();

  connect(res: ServerResponse): void {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    });
    this.#open.add(res);
    res.on('close', () => this.#open.delete(res));
    res.write(`retry: 1500\ndata: ${JSON.stringify({ type: 'hello' } satisfies ServerEvent)}\n\n`);
  }

  send(event: ServerEvent): void {
    this.#write(`data: ${JSON.stringify(event)}\n\n`);
  }

  close(): void {
    clearInterval(this.#beat);
    for (const res of this.#open) res.end();
    this.#open.clear();
  }

  #write(text: string): void {
    for (const res of this.#open) res.write(text);
  }
}
