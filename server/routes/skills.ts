import type { Router } from '../http.ts';

export default (router: Router): Router =>
  router.get('/api/skills', (_req, _res, { skills }) => skills.list()).get('/api/claude', (_req, _res, { skills }) => skills.claude());
