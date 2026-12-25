import type { Router } from '../http.ts';

export default (router: Router): Router => router.get('/api/plugins', (_req, _res, { plugins }) => plugins.list());
