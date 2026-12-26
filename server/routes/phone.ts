import type { Router } from '../http.ts';
import type { Phone } from '../phone/index.ts';
import type { Workspaces } from '../workspaces.ts';

/** For the page on this computer only. None of this is ever open to a phone. */
export default (router: Router, _desk: Workspaces, phone: Phone): Router =>
  router
    .get('/api/phone', (_req, _res, ctx) => phone.status(ctx))
    .put('/api/phone/reminders', async (req, _res, ctx) => {
      await phone.reminders.change(ctx, await req.json());
      return phone.status(ctx);
    })
    .get('/api/phone/calendar', (_req, res, ctx) => {
      const file = Buffer.from(phone.reminders.file(ctx));
      res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'attachment; filename="Atlas reminders.ics"', 'content-length': file.length, 'cache-control': 'no-store' });
      res.end(file);
    });
