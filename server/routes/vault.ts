import type { Bootstrap } from '../../shared/types.ts';
import type { Router } from '../http.ts';

export default (router: Router): Router =>
  router
    .get('/api/vault', (_req, _res, { info, settings, notebook }): Bootstrap => ({
      vault: info,
      settings: settings.value,
      notes: notebook.list(),
      folders: notebook.folders,
    }))
    .get('/api/events', (_req, res, { events }) => events.connect(res))
    .get('/api/settings', (_req, _res, { settings }) => settings.value)
    .put('/api/settings', async (req, _res, { settings, notebook, events, info }) => {
      const value = await settings.update(await req.json());
      info.name = value.name;
      notebook.regroup();
      events.send({ type: 'settings', settings: value });
      return value;
    });
