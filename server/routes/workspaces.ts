import type { Router } from '../http.ts';
import type { Workspaces } from '../workspaces.ts';

export default (router: Router, desk: Workspaces): Router =>
  router
    .get('/api/workspaces', () => desk.all())
    .post('/api/workspaces', async (req) => desk.add(await req.json()))
    .put('/api/workspaces/:id', async (req) => desk.edit(req.params.id!, await req.json()))
    // Only the entry goes. Atlas never deletes a workspace.
    .delete('/api/workspaces/:id', (req) => desk.remove(req.params.id!))
    .post('/api/workspaces/:id/open', async (req, _res, ctx) => {
      const { stop } = await req.json<{ stop?: unknown }>();
      await desk.switchTo(req.params.id!, ctx, { stop: stop === true });
    });
