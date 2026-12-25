import type { SetupRequest, StarterNote } from '../../shared/types.ts';
import type { Router } from '../http.ts';
import { listStarter, readStarter, setUp } from '../starter.ts';

export default (router: Router): Router =>
  router
    // What the welcome screen can promise before anything is written.
    .get('/api/setup', async (): Promise<StarterNote[]> => listStarter(await readStarter()))
    .post('/api/setup', async (req, _res, ctx) => setUp(ctx, await req.json<Partial<SetupRequest>>()));
