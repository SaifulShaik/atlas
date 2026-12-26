import { openNotes } from '../ask/open.ts';
import type { Router } from '../http.ts';

export default (router: Router): Router => router.get('/api/ask/open', (_req, _res, core) => openNotes(core));
