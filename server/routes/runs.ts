import type { Router } from '../http.ts';

export default (router: Router): Router => router.get('/api/runs', (_req, _res, { runs }) => runs.list());
