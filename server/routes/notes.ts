import { isDay, toDay } from '../../shared/dates.ts';
import { dirname, freePath, isNote, join, titleOf } from '../../shared/paths.ts';
import { parseTaskLine, setTaskDone, setTaskDue } from '../../shared/tasks.ts';
import type { NoteMeta } from '../../shared/types.ts';
import { badRequest, conflict, type Router } from '../http.ts';
import { cleanNewPath, cleanNotePath, cleanPath } from '../vault.ts';

const text = (value: unknown, name: string): string => {
  if (typeof value !== 'string') throw badRequest(`"${name}" must be text.`);
  return value;
};

export default (router: Router): Router =>
  router
    // One note with its text.
    .get('/api/notes/*', (req, _res, { notebook }) => notebook.read(cleanNotePath(req.params['*'])))

    // Save. Send the `rev` you started from; a 409 "changed" answer carries the newer version.
    .put('/api/notes/*', async (req, _res, { notebook }) => {
      const path = cleanNotePath(req.params['*']);
      const body = await req.json<{ content: unknown; baseRev: unknown }>();
      return notebook.save(path, text(body.content, 'content'), body.baseRev === null ? null : text(body.baseRev, 'baseRev'));
    })

    // Create. With `unique` a taken name gets a number instead of an error.
    .post('/api/notes', async (req, _res, { notebook }) => {
      const body = await req.json<{ path: unknown; content?: unknown; unique?: unknown }>();
      const path = cleanNewPath(body.path);
      const content = body.content === undefined ? '' : text(body.content, 'content');
      const free = body.unique === true ? freePath(dirname(path), titleOf(path), (p) => notebook.has(p)) : path;
      return notebook.create(free, content);
    })

    // Goes to the trash inside .atlas. The ticket brings it back.
    .delete('/api/notes/*', async (req, _res, { notebook }) => ({ ticket: await notebook.trash(cleanNotePath(req.params['*'])) }))
    .post('/api/restore', async (req, _res, { notebook }) => notebook.restore(text((await req.json<{ ticket: unknown }>()).ticket, 'ticket')))

    // Move or rename a note or a folder. Links follow.
    .post('/api/move', async (req, _res, { notebook }) => {
      const body = await req.json<{ from: unknown; to: unknown }>();
      const from = cleanPath(body.from);
      if (isNote(from)) return notebook.move(from, cleanNewPath(body.to));
      const to = dirname(cleanNewPath(`${text(body.to, 'to')}/x.md`));
      if (to.startsWith(`${from}/`)) throw badRequest('A folder cannot move into itself.');
      return notebook.move(from, to);
    })

    .post('/api/folders', async (req, _res, { notebook }) => {
      const { path } = await req.json<{ path: unknown }>();
      await notebook.createFolder(dirname(cleanNewPath(`${text(path, 'path')}/x.md`)));
    })

    // Only an empty folder can go. Creating it again is the way back.
    .delete('/api/folders/*', (req, _res, { notebook }) => notebook.removeFolder(cleanPath(req.params['*'])))

    // Tick a task or change its date, wherever it is. The text finds it again if lines moved.
    .post('/api/tasks', async (req, _res, { notebook }): Promise<NoteMeta> => {
      const body = await req.json<{ path: unknown; line: unknown; text: unknown; done?: unknown; due?: unknown }>();
      const path = cleanNotePath(body.path);
      const wanted = text(body.text, 'text');
      const { content, meta } = await notebook.read(path);
      const same = meta.tasks.filter((task) => task.text === wanted);
      const task = same.sort((a, b) => Math.abs(a.line - Number(body.line)) - Math.abs(b.line - Number(body.line)))[0];
      const lines = content.split('\n');
      const line = task && lines[task.line - 1];
      if (!task || !line || !parseTaskLine(line.trimEnd())) {
        throw conflict('changed', 'That task changed or moved. Open the note to see it.');
      }
      const ending = line.endsWith('\r') ? '\r' : '';
      let next = line.trimEnd();
      if (typeof body.done === 'boolean') next = setTaskDone(next, body.done, toDay(new Date()));
      if (body.due !== undefined) {
        if (body.due !== null && !isDay(String(body.due))) throw badRequest('Write the day as YYYY-MM-DD.');
        next = setTaskDue(next, body.due as string | null);
      }
      lines[task.line - 1] = next + ending;
      return notebook.save(path, lines.join('\n'), meta.rev);
    })

    // Today's daily note, made from the template the first time.
    .post('/api/daily', async (req, _res, { notebook, settings }) => {
      const { day } = await req.json<{ day: unknown }>();
      if (typeof day !== 'string' || !isDay(day)) throw badRequest('Write the day as YYYY-MM-DD.');
      const { daily, templates } = settings.value.folders;
      const path = join(daily, `${day}.md`);
      const existing = notebook.peek(path);
      if (existing) return existing.meta;
      const template = notebook.peek(join(templates, 'Daily note.md'))?.content ?? '## Today\n\n- [ ] \n\n## Notes\n\n';
      return { ...(await notebook.create(path, template.replaceAll('{{date}}', day).replaceAll('{{title}}', day))), made: true };
    });
