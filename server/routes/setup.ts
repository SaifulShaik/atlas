import { startAreas } from '../../shared/areas.ts';
import type { SetupRequest, StarterNote } from '../../shared/types.ts';
import type { Router } from '../http.ts';
import type { Workspaces } from '../workspaces.ts';
import { listStarter, readStarter, setUp } from '../starter.ts';

export default (router: Router, desk: Workspaces): Router =>
  router
    // What the welcome screen can promise before anything is written.
    .get('/api/setup', async (_req, _res, { info: { kind } }): Promise<StarterNote[]> => listStarter(await readStarter(kind), startAreas(kind)))
    .post('/api/setup', async (req, _res, ctx) => {
      const done = await setUp(ctx, await req.json<Partial<SetupRequest>>());
      await desk.named(ctx);
      return done;
    });
