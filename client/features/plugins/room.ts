import { ofWorkspace } from '../../lib/workspace.ts';
import runtime from './runtime.js?raw';

/** How often Atlas knocks, and how many knocks may go without an answer. */
const KNOCK = 4000;
const SILENT = 2;
/** More messages than this between two knocks is not work any more. */
const FLOOD = 6000;

interface Wanted {
  /** A call from the plugin. What it returns goes back to the plugin. */
  onCall: (name: string, args: unknown[]) => unknown;
  /** Something in the plugin failed, but it goes on. */
  onTrouble: (text: string) => void;
  /** The plugin cannot go on. The room is closed already. */
  onEnd: (text: string) => void;
}

export interface Room {
  /** Runs one of the plugin's functions, by the number it gave Atlas. */
  run: (handle: number, args: unknown[], show?: boolean) => Promise<unknown>;
  tellChanged: () => void;
  /** Ends the worker, with everything that runs in it. */
  close: () => void;
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object';

/**
 * Starts a plugin in a worker, inside a sandboxed frame without content. See server/plugins/frame.ts for the walls.
 * Everything that comes out of the room is untrusted: it is only ever read as data.
 */
export function openRoom(code: string, { onCall, onTrouble, onEnd }: Wanted): Room {
  const frame = document.createElement('iframe');
  const { port1: port, port2 } = new MessageChannel();
  const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  let last = 0;
  let unanswered = 0;
  let messages = 0;

  const ask = (message: object): Promise<unknown> =>
    new Promise((resolve, reject) => {
      waiting.set(++last, { resolve, reject });
      port.postMessage({ ask: last, ...message });
    });
  const close = (): void => {
    clearInterval(knocks);
    port.close();
    frame.remove();
    waiting.clear();
  };
  const end = (text: string): void => {
    close();
    onEnd(text);
  };
  const knocks = setInterval(() => {
    messages = 0;
    if (unanswered >= SILENT) return end('It stopped answering.');
    unanswered++;
    void ask({}).then(() => (unanswered = 0));
  }, KNOCK);

  const answerCall = async (id: unknown, name: string, args: unknown[]): Promise<void> => {
    try {
      port.postMessage({ id, value: await onCall(name, args) });
    } catch (error) {
      const { message, code: reason } = error as Error & { code?: string };
      port.postMessage({ id, error: { message, code: reason } });
    }
  };

  port.onmessage = ({ data }: MessageEvent<unknown>) => {
    if (++messages > FLOOD) return end('It asked for too much at once.');
    if (!isObject(data)) return;
    if (typeof data.call === 'string') return void answerCall(data.id, data.call, Array.isArray(data.args) ? data.args : []);
    if (typeof data.answer === 'number') {
      const asked = waiting.get(data.answer);
      waiting.delete(data.answer);
      if (typeof data.error === 'string') asked?.reject(new Error(data.error));
      else asked?.resolve(data.value);
      return;
    }
    if (typeof data.trouble === 'string') onTrouble(data.trouble);
    if (typeof data.failed === 'string') end(data.failed);
  };

  frame.sandbox.add('allow-scripts');
  frame.hidden = true;
  frame.title = 'Plugin';
  frame.src = ofWorkspace('/api/plugins/frame');
  // The frame has no address to name here. Only its own small script can listen, and it is the same for every plugin.
  frame.addEventListener('load', () => frame.contentWindow!.postMessage({ runtime, code }, '*', [port2]), { once: true });
  document.body.append(frame);

  return { run: (run, args, show) => ask({ run, args, show }), tellChanged: () => port.postMessage({ changed: true }), close };
}
