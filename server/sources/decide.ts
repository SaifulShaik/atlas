import type { LearnedNote, Learning } from '../../shared/types.ts';
import { dirname, freePath, titleOf } from '../../shared/paths.ts';
import type { Notebook } from '../notebook.ts';
import { cleanNewPath, revOf } from '../vault.ts';
import type { Known, SourceStore } from './store.ts';

/** Saves the chosen summaries. One that somebody has worked on since stays as it is, and the new one gets a name of its own. */
export async function saveLearned({ source, notes }: Learning, chosen: ReadonlySet<string>, notebook: Notebook, store: SourceStore): Promise<void> {
  const known: [string, Partial<Known>][] = [];
  try {
    for (const note of notes.filter(({ id }) => chosen.has(id))) {
      const saved = (await replace(note, notebook)) ?? (await notebook.create(cleanNewPath(freePath(dirname(note.path), titleOf(note.path), (path) => notebook.has(path))), note.content));
      if (saved.path !== note.path) Object.assign(note, { path: saved.path, title: saved.title, before: null, baseRev: null });
      note.savedPath = saved.path;
      known.push([note.id, { path: saved.path, rev: saved.rev }]);
    }
  } finally {
    // Also when one of them could not be saved, so the others are not made twice.
    await store.remember(source, known);
  }
}

async function replace({ path, content, before, baseRev }: LearnedNote, notebook: Notebook) {
  if (before === null || !baseRev || !notebook.has(path)) return null;
  return notebook.save(path, content, baseRev).catch(() => null);
}

/** Takes all of that back, except where somebody has changed a note since. Returns how many of those there are. */
export async function undoLearned({ source, notes }: Learning, notebook: Notebook, store: SourceStore): Promise<number> {
  const known: [string, Partial<Known>][] = [];
  let kept = 0;
  for (const note of notes) {
    if (!note.savedPath) continue;
    const now = notebook.has(note.savedPath) ? await notebook.read(note.savedPath).catch(() => null) : null;
    if (now && now.meta.rev !== revOf(note.content)) {
      kept++;
      continue;
    }
    if (now && note.before !== null) {
      const { rev } = await notebook.save(note.savedPath, note.before, now.meta.rev);
      note.baseRev = rev;
      known.push([note.id, { path: note.savedPath, rev }]);
    } else {
      if (now) await notebook.trash(note.savedPath);
      known.push([note.id, { path: null, rev: null }]);
    }
    note.savedPath = null;
  }
  await store.remember(source, known);
  return kept;
}
