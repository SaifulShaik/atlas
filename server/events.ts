import type { ServerResponse } from 'node:http';
import type { ServerEvent } from '../shared/types.ts';

/** Knows whether someone looks at Atlas right now. What only serves the eyes can wait while nobody does. */
export interface Audience {
  readonly watched: boolean;
  /** Tells every change. Returns a function that stops it. */
  onWatched: (listener: (watched: boolean) => void) => () => void;
}

/** Pushes live updates to every open window with server-sent events. */
export class Events implements Audience {
  readonly #open = new Set<ServerResponse>();
  readonly #watching = new Set<(watched: boolean) => void>();
  #watched = false;
  readonly #beat = setInterval(() => this.#watched && this.#write(': still here\n\n'), 25_000).unref();

  connect(res: ServerResponse): void {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    });
    this.#open.add(res);
    res.on('close', () => {
      this.#open.delete(res);
      if (!this.#open.size) this.look(false);
    });
    res.write(`retry: 1500\ndata: ${JSON.stringify({ type: 'hello' } satisfies ServerEvent)}\n\n`);
    this.look(true);
  }

  get watched(): boolean {
    return this.#watched;
  }

  onWatched(listener: (watched: boolean) => void): () => void {
    this.#watching.add(listener);
    return () => this.#watching.delete(listener);
  }

  /** A page says when it is hidden or shown again. With several windows the last word counts, which at worst delays a look at the disk. */
  look(wanted: boolean): void {
    const watched = wanted && this.#open.size > 0;
    if (watched === this.#watched) return;
    this.#watched = watched;
    for (const listener of this.#watching) listener(watched);
  }

  /** The last word to every window: this workspace is not open any more. */
  leave(): void {
    this.send({ type: 'closed' });
    for (const res of this.#open) res.end();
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
