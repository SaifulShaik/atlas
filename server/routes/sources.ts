import type { Router } from '../http.ts';

/** Reading Notion and Google Drive. Closed to phones, like everything that is not in server/phone/door.ts. */
export default (router: Router): Router =>
  router
    .get('/api/sources', (_req, _res, { runs }) => runs.sources.info())
    .put('/api/sources/:id', async (req, _res, { runs }) => {
      const change = await req.json<object>();
      await runs.changeSource(req.params.id, (id) => runs.sources.set(id, change));
      return runs.sources.info();
    })
    .post('/api/sources/:id/forget', async (req, _res, { runs }) => {
      await runs.changeSource(req.params.id, (id) => runs.sources.forget(id));
      return runs.sources.info();
    })
    .post('/api/sources/:id/learn', async (req, _res, { runs }) => runs.learn(req.params.id, await req.json()));
