const DAYS = 60;

/** @param {import('../../../client/features/plugins/api.ts').Atlas} atlas */
export default function start(atlas) {
  atlas.commands.add({
    title: 'Show me something I forgot',
    run: async () => {
      const before = Date.now() - DAYS * 24 * 60 * 60 * 1000;
      const old = (await atlas.notes.list()).filter((note) => note.modified < before);
      if (!old.length) return atlas.ui.toast(`You touched every note in the last ${DAYS} days.`);
      const note = old[Math.floor(Math.random() * old.length)];
      await atlas.notes.open(note.path);
    },
  });
}
