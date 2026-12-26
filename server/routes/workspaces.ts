import type { Router } from '../http.ts';
import type { Workspaces } from '../workspaces.ts';

export default (router: Router, desk: Workspaces): Router =>
  router.post('/api/workspaces/:id/open', async (req, _res, ctx) => {
    const { stop } = await req.json<{ stop?: unknown }>();
    await desk.switchTo(req.params.id!, ctx, { stop: stop === true });
  });
