import type { Bootstrap } from '../../shared/types.ts';
import { badRequest, type Router } from '../http.ts';
import type { Phone } from '../phone/index.ts';
import type { Workspaces } from '../workspaces.ts';

export default (router: Router, desk: Workspaces, phone: Phone): Router =>
  router
    .get('/api/vault', (_req, _res, { info, settings, notebook }): Bootstrap => ({
      vault: info,
      settings: settings.value,
      notes: notebook.list(),
      folders: notebook.folders,
    }))
    .get('/api/events', (_req, res, { events }) => events.connect(res))
    .put('/api/looking', async (req, _res, { events }) => {
      const { looking } = await req.json<{ looking?: unknown }>();
      if (typeof looking !== 'boolean') throw badRequest('Say true or false.');
      events.look(looking);
    })
    .get('/api/settings', (_req, _res, { settings }) => settings.value)
    .put('/api/settings', async (req, _res, ctx) => {
      const { settings, notebook, events, info } = ctx;
      const value = await settings.update(await req.json());
      info.name = value.name;
      notebook.regroup();
      events.send({ type: 'settings', settings: value });
      // The days of warning may have changed.
      phone.reminders.later();
      await desk.named(ctx);
      return value;
    });
