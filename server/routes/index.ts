import { Router } from '../http.ts';
import type { Phone } from '../phone/index.ts';
import type { Workspaces } from '../workspaces.ts';
import ask from './ask.ts';
import capture from './capture.ts';
import files from './files.ts';
import notes from './notes.ts';
import outside from './outside.ts';
import phoneRoutes from './phone.ts';
import plugins from './plugins.ts';
import runs from './runs.ts';
import search from './search.ts';
import setup from './setup.ts';
import skills from './skills.ts';
import sources from './sources.ts';
import talk from './talk.ts';
import vault from './vault.ts';
import workspaces from './workspaces.ts';

export function makeRouter(desk: Workspaces, phone: Phone): Router {
  const router = new Router();
  for (const add of [vault, notes, files, search, capture, setup, skills, runs, ask, talk, outside, sources, plugins, workspaces, phoneRoutes]) add(router, desk, phone);
  return router;
}
