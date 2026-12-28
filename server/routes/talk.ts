import type { TalkEvent } from '../../shared/types.ts';
import { claudeStatus } from '../claude.ts';
import { badRequest, readJson, type Router } from '../http.ts';

/** Long enough for ten minutes of talking. */
const MOST = 16_000;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export default (router: Router): Router =>
  router
    // Somebody opened the conversation. Claude Code starts now, so that the first answer comes sooner.
    .post('/api/talk/ready', async (_req, _res, { talk }) => {
      const status = await claudeStatus();
      if (!status.problem) void talk.ready();
      return status;
    })
    /** Answers with one JSON object a line, while Claude still writes. Hanging up ends the answer. */
    .post('/api/talk', async (req, res, { talk }) => {
      const body = await readJson<{ said?: unknown; done?: unknown }>(req.raw, 256 * 1024);
      const said = text(body.said);
      if (!said) throw badRequest('Say something first.');
      if (said.length > MOST) throw badRequest('That is too long for one turn. Say it in parts.');
      const stop = new AbortController();
      res.once('close', () => stop.abort());
      res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      const send = (event: TalkEvent): void => void (res.writableEnded || res.destroyed || res.write(`${JSON.stringify(event)}\n`));
      const problem = await talk.say({ said, done: text(body.done).slice(0, 4000) }, (words) => send({ type: 'text', text: words }), stop.signal);
      send(problem ? { type: 'problem', text: problem } : { type: 'end' });
      res.end();
    })
    .delete('/api/talk', async (_req, _res, { talk }) => {
      await talk.end();
      return { ok: true };
    });
