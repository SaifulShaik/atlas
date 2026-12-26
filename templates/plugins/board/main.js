// A task with the tag #doing is in the middle column. Everything the board knows is in your notes.

/** @param {import('../../../client/features/plugins/api.ts').Atlas} atlas */
export default async function start(atlas) {
  let area = await atlas.store.get('area', '');

  await atlas.page({
    title: 'Board',
    wide: true,
    show: async () => {
      const areas = await atlas.areas();
      const monday = atlas.day.monday(atlas.day.today());
      const tasks = (await atlas.notes.list()).filter((note) => !area || note.area === area).flatMap((note) => note.tasks.map((task) => ({ ...task, from: note.title })));
      const open = tasks.filter((task) => !task.done).sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9'));
      return [
        {
          field: 'Area',
          value: area,
          choices: [{ value: '', label: 'All areas' }, ...areas.map(({ id, name }) => ({ value: id, label: name }))],
          change: async (value) => {
            area = value;
            await atlas.store.set('area', value);
          },
        },
        {
          columns: [
            { id: 'todo', title: 'To do', rows: open.filter((task) => !isDoing(task)).map(card), empty: 'No open tasks.' },
            { id: 'doing', title: 'Doing', rows: open.filter(isDoing).map(card), empty: 'Move a task here when you start it.' },
            { id: 'done', title: 'Done this week', rows: tasks.filter((task) => task.done && task.doneOn >= monday).map(card), empty: 'Nothing yet.' },
          ],
          move,
        },
      ];
    },
  });

  /** Writes the new state into the line of the task. `id` is the path of the note and the line. */
  async function move(id, column) {
    const at = id.lastIndexOf(':');
    const path = id.slice(0, at);
    const { content, rev } = await atlas.notes.read(path);
    const lines = content.split('\n');
    const index = Number(id.slice(at + 1)) - 1;
    lines[index] = change(lines[index], column, atlas.day.today());
    try {
      await atlas.notes.save(path, lines.join('\n'), rev);
    } catch (error) {
      if (error.code !== 'changed') throw error;
      await atlas.ui.toast('That note changed a moment ago. Please try again.');
    }
  }
}

const isDoing = (task) => /(^|\s)#doing(?=\s|$)/.test(task.text);

const short = (day) => new Date(`${day}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

const card = (task) => ({
  id: task.id,
  title: task.text.replace(/(^|\s)#doing(?=\s|$)/, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').trim() || 'Task',
  detail: task.done || !task.due ? task.from : `${task.from}, due ${short(task.due)}`,
  note: task.path,
  line: task.line,
});

/** The same line, ticked or not, with the right marks at its end. */
export function change(line, column, today) {
  const task = /^(\s*(?:[-*+]|\d+[.)])\s+\[)[ xX](\]\s.*?)(\r?)$/.exec(line ?? '');
  if (!task) throw new Error('The task is no longer where it was.');
  const text = task[2].replace(/\s+#doing(?=\s|$)/, '').replace(/\s+(?:done:\s?|✅\s?)\d{4}-\d{2}-\d{2}(?=\s|$)/u, '').trimEnd();
  const mark = { todo: '', doing: ' #doing', done: ` done:${today}` }[column];
  return `${task[1]}${column === 'done' ? 'x' : ' '}${text}${mark}${task[3]}`;
}
