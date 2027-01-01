import type { TalkEvent } from '../../shared/types.ts';
import { claudeStatus } from '../claude.ts';
import { takeBack } from '../talk/undo.ts';
import { countFree, readUsage } from '../talk/usage.ts';
import { doCoach } from '../talk/coach.ts';
import { memoryForClaude, readMemory } from '../../shared/memory.ts';
import { doJob } from '../talk/hands.ts';
import { doResearch } from '../talk/research.ts';
import { notesMeant, type JobEvent } from '../../shared/talk/jobs.ts';
import { checkup } from '../checkup.ts';
import { getOrders, putOrders } from '../orders.ts';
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
      const problem = await talk.say({ said, done: text(body.done).slice(0, 12_000) }, (words) => send({ type: 'text', text: words }), stop.signal);
      send(problem ? { type: 'problem', text: problem } : { type: 'end' });
      res.end();
    })
    .get('/api/talk/usage', () => readUsage())
    .post('/api/talk/job/undo', async (req) => {
      const { id } = await readJson<{ id?: unknown }>(req.raw);
      return { failed: await takeBack(text(id)) };
    })
    /** Does something in the browser or on this computer. Hanging up ends it. */
    .post('/api/talk/job', async (req, res, core) => {
      const { info, notebook } = core;
      const body = await readJson<Record<string, unknown>>(req.raw, 256 * 1024);
      const said = text(body.said);
      if (!said || said.length > MOST) throw badRequest('Say what to do, in a few sentences.');
      const stop = new AbortController();
      res.once('close', () => stop.abort());
      res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      const send = (event: JobEvent): void => void (res.writableEnded || res.destroyed || res.write(`${JSON.stringify(event)}\n`));
      if (body.on === 'coach') await doCoach({ said, before: text(body.before).slice(-4000) }, core, send, stop.signal);
      else if (body.on === 'research') await doResearch({ said, before: text(body.before).slice(-4000), soFar: text(body.soFar).slice(0, 4000), isDeep: body.hard === true }, info.kind, send, stop.signal);
      else await doJob({ memory: body.on === 'mac' ? memoryForClaude(readMemory(notebook.list(), core.settings.value)) : [], notes: body.on === 'mac' ? notesMeant(`${text(body.before).slice(-300)} ${said}`, notebook.list()) : [], on: body.on === 'mac' || body.on === 'mail' ? body.on : 'web', account: body.on === 'mail' ? core.settings.value.talk.accounts.find(({ address }) => address === (body.account as { address?: unknown } | undefined)?.address) : undefined, alone: body.alone === true, hard: body.on === 'mail' || body.hard === true, yes: body.yes === true, said, before: text(body.before).slice(-4000), soFar: text(body.soFar).slice(0, 4000), calendar: text(body.calendar).slice(0, 8000) }, info, send, stop.signal);
      res.end();
    })
    .get('/api/checkup', (_req, _res, { info, settings }) => checkup(info.path, settings.value.talk.city))
    .post('/api/talk/free', async () => {
      await countFree();
      return { ok: true };
    })
    .get('/api/orders', (_req, _res, { info }) => getOrders(info.path))
    .put('/api/orders', async (req, _res, { info }) => putOrders(info.path, (await readJson<{ orders?: unknown }>(req.raw)).orders))
    .delete('/api/talk', async (_req, _res, { talk }) => {
      await talk.end();
      return { ok: true };
    });
