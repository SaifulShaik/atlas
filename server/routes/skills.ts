import { notFound, type Router } from '../http.ts';

export default (router: Router): Router =>
  router
    .get('/api/skills', (_req, _res, { skills }) => skills.list())
    .get('/api/skills/:id', async (req, _res, { skills }) => {
      const skill = await skills.read(req.params.id!);
      if (!skill) throw notFound('That skill is not on this computer any more.');
      const { meta, content, files } = skill;
      return { meta, content, files };
    })
    .get('/api/claude', (_req, _res, { skills }) => skills.claude());
