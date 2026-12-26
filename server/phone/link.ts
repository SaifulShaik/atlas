import type { Readable, Writable } from 'node:stream';

/** A longer line than this is not from the app. */
const MOST = 1024 * 1024;
/** The app answers at once, unless it waits for a person. */
const USUAL = 30_000;

export interface AppLink {
  /** Asks the Mac app to do something and waits for its answer. */
  ask: <T = unknown>(what: string, detail?: object, patience?: number) => Promise<T>;
  /** Hears what the app tells without being asked. */
  onNews: (listener: (news: string) => void) => void;
}

interface Waiting {
  resolve: (value: never) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * The line to the Mac app that started this server: one line of JSON for each question and each answer.
 * It runs through the pipes between the two programs, so no page and no other program can use it. Questions go out
 * where the server also prints for people. The secret word of this start tells the app which lines are meant for it.
 */
export function openLink({ secret, input, output }: { secret: string; input: Readable; output: Writable }): AppLink {
  if (!/^[\da-f]{32,}$/.test(secret)) throw new Error('The Mac app gave no usable secret.');
  const waiting = new Map<number, Waiting>();
  const listeners = new Set<(news: string) => void>();
  let last = 0;
  let over = false;
  let rest = '';

  const settle = (id: number): Waiting | undefined => {
    const one = waiting.get(id);
    clearTimeout(one?.timer);
    waiting.delete(id);
    return one;
  };

  const read = (line: string): void => {
    let answer: { id?: unknown; value?: unknown; error?: unknown; news?: unknown } | null;
    try {
      answer = JSON.parse(line);
    } catch {
      return;
    }
    if (typeof answer?.news === 'string') for (const listener of listeners) listener(answer.news);
    if (typeof answer?.id !== 'number') return;
    const one = settle(answer.id);
    if (typeof answer.error === 'string') one?.reject(new Error(answer.error.slice(0, 300)));
    else one?.resolve(answer.value as never);
  };

  input.setEncoding('utf8');
  input.on('data', (text: string) => {
    const lines = (rest + text).split('\n');
    rest = lines.pop()!;
    if (rest.length > MOST) rest = '';
    lines.forEach(read);
  });
  input.on('end', () => {
    over = true;
    for (const id of waiting.keys()) settle(id)?.reject(new Error('The Mac app is closing.'));
  });

  return {
    ask: (what, detail = {}, patience = USUAL) =>
      new Promise((resolve, reject) => {
        if (over) return reject(new Error('The Mac app is closing.'));
        const id = ++last;
        const timer = setTimeout(() => settle(id)?.reject(new Error('The Mac app did not answer.')), patience).unref();
        waiting.set(id, { resolve, reject, timer });
        output.write(`${secret} ${JSON.stringify({ ...detail, id, ask: what })}\n`);
      }),
    onNews: (listener) => void listeners.add(listener),
  };
}
