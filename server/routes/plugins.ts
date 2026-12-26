import { badRequest, type Router } from '../http.ts';
import { FRAME, FRAME_POLICY } from '../plugins/frame.ts';

const text = (value: unknown, name: string): string => {
  if (typeof value !== 'string') throw badRequest(`"${name}" must be text.`);
  return value;
};

export default (router: Router): Router =>
  router
    .get('/api/plugins', async (_req, _res, { plugins }) => {
      await plugins.rescan();
      return plugins.list();
    })
    .get('/api/plugins/setup', (_req, _res, { plugins }) => plugins.setup())
    .post('/api/plugins', async (req, _res, { plugins }) => plugins.addExample(text((await req.json<{ example: unknown }>()).example, 'example')))
    .post('/api/plugins/restore', async (req, _res, { plugins }) => plugins.restore(text((await req.json<{ ticket: unknown }>()).ticket, 'ticket')))

    // The sandbox. The same for every plugin, and empty.
    .get('/api/plugins/frame', (_req, res) => {
      res.setHeader('content-security-policy', FRAME_POLICY);
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.setHeader('cache-control', 'no-store');
      res.end(FRAME);
    })

    // Switching on needs the `rev` the founder was asked about.
    .put('/api/plugins/:id', async (req, _res, { plugins }) => {
      const { on, rev } = await req.json<{ on: unknown; rev?: unknown }>();
      return on === true ? plugins.switchOn(req.params.id!, text(rev, 'rev')) : plugins.switchOff(req.params.id!);
    })
    .delete('/api/plugins/:id', (req, _res, { plugins }) => plugins.remove(req.params.id!))

    // Code goes out as JSON, so no page can ever load it as a script.
    .get('/api/plugins/:id/code', (req, _res, { plugins }) => plugins.code(req.params.id!))
    .get('/api/plugins/:id/data', (req, _res, { plugins }) => plugins.data(req.params.id!))
    .put('/api/plugins/:id/data', async (req, _res, { plugins }) => {
      const { key, value } = await req.json<{ key: unknown; value?: unknown }>();
      await plugins.keep(req.params.id!, key, value);
    })
    .post('/api/plugins/:id/save', async (req, _res, { plugins }) => {
      const { path, content, rev } = await req.json<{ path: unknown; content: unknown; rev: unknown }>();
      return plugins.save(req.params.id!, path, content, rev);
    });
