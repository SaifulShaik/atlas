import type { Router } from '../http.ts';
import { sourceId } from '../sources/store.ts';

/** Reading Notion and Google Drive. Closed to phones, like everything that is not in server/phone/door.ts. */
export default (router: Router): Router =>
  router
    .get('/api/sources', (_req, _res, { runs }) => runs.sources.info())
    .put('/api/sources/:id', async (req, _res, { runs }) => {
      await runs.sources.set(sourceId(req.params.id), await req.json());
      return runs.sources.info();
    })
    .post('/api/sources/:id/forget', async (req, _res, { runs }) => {
      await runs.sources.forget(sourceId(req.params.id));
      return runs.sources.info();
    })
    .post('/api/sources/:id/learn', async (req, _res, { runs }) => runs.learn(req.params.id, await req.json()));
