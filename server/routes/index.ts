import { Router } from '../http.ts';
import capture from './capture.ts';
import files from './files.ts';
import notes from './notes.ts';
import plugins from './plugins.ts';
import runs from './runs.ts';
import search from './search.ts';
import setup from './setup.ts';
import skills from './skills.ts';
import vault from './vault.ts';

export function makeRouter(): Router {
  const router = new Router();
  for (const add of [vault, notes, files, search, capture, setup, skills, runs, plugins]) add(router);
  return router;
}
