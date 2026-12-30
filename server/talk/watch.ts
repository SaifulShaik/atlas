import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Verdict } from './guard.ts';
import type { Before } from './undo.ts';

export interface Watch {
  /** Settings for Claude Code that send every call through here first. */
  settings: string;
  close: () => void;
}

/** Every call of a job on this computer or in a mailbox waits here for its answer. Without one it does not run. */
export async function openWatch(allows: (tool: string, input: Record<string, unknown>) => Verdict | Promise<Verdict>, before?: Before): Promise<Watch> {
  const secret = `/${randomBytes(24).toString('hex')}`;
  const server = createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== secret) return void res.writeHead(404).end();
    let body = '';
    req.setEncoding('utf8').on('data', (text: string) => (body += text));
    req.on('end', () => {
      void (async () => {
        const { tool_name: tool, tool_input: input } = JSON.parse(body) as { tool_name: string; tool_input: Record<string, unknown> };
        const verdict = await allows(tool, input ?? {});
        if (verdict.ok) await before?.keep(tool, input ?? {});
        const hookSpecificOutput = { hookEventName: 'PreToolUse', permissionDecision: verdict.ok ? 'allow' : 'deny', ...(!verdict.ok && { permissionDecisionReason: verdict.why }) };
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ hookSpecificOutput }));
        // Not a 2xx counts as a failed check, and then the call is blocked.
      })().catch(() => res.writeHead(400).end());
    });
  });
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${secret}`;
  return {
    settings: JSON.stringify({ hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'http', url, timeout: 30, onFailure: 'block' }] }] } }),
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
