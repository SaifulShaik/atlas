import type { Router } from '../http.ts';

export default (router: Router): Router =>
  router
    .get('/api/runs', (_req, _res, { runs }) => runs.list())
    .post('/api/runs', async (req, _res, { runs }) => runs.start(await req.json()))
    .post('/api/runs/:id/stop', (req, _res, { runs }) => runs.stop(req.params.id!))
    .post('/api/runs/:id/approve', async (req, _res, { runs }) => runs.approve(req.params.id!, await req.json()))
    .post('/api/runs/:id/reject', (req, _res, { runs }) => runs.reject(req.params.id!))
    .post('/api/runs/:id/undo', (req, _res, { runs }) => runs.undo(req.params.id!));
