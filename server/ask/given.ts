import type { AskScope, NoteMeta, NotePath } from '../../shared/types.ts';
import { inFolder } from '../../shared/paths.ts';
import type { Core } from '../context.ts';

/** Together the notes may be this long. That is about 40,000 tokens. */
const MAX_TOGETHER = 160_000;
/** One very long note must not push out all the others. */
const MAX_EACH = 40_000;

export interface Given {
  /** Notes that go into the prompt with their text. Null when Claude looks for them by itself. */
  notes: { path: NotePath; content: string }[] | null;
  /** Notes an answer may name as its source. */
  sources: NoteMeta[];
  /** How many notes of the choice did not fit. */
  left: number;
}

/**
 * Chooses the notes for one question. What was chosen goes into the prompt as text, and then Claude gets no way to open
 * any other file. Only "everything" in a big workspace is too much for that: there Claude searches the folder itself.
 */
export function giveNotes({ notebook, settings }: Pick<Core, 'notebook' | 'settings'>, scope: AskScope, except: NotePath | null = null): Given {
  const { areas, folders } = settings.value;
  const area = areas.find(({ id }) => id === scope.area);
  const all = notebook.list().filter(({ path }) => path !== except && !inFolder(path, folders.templates));
  const isHome = ({ title, folder }: NoteMeta): boolean => !!area && title.toLowerCase() === area.name.toLowerCase() && folder.toLowerCase() === area.folder.toLowerCase();
  const wanted = scope.notes.length
    ? scope.notes.flatMap((path) => all.find((note) => note.path === path) ?? [])
    : all.filter((note) => !scope.area || note.area === scope.area).sort((a, b) => Number(isHome(b)) - Number(isHome(a)) || b.modified - a.modified);

  const notes: NonNullable<Given['notes']> = [];
  const sources: NoteMeta[] = [];
  let room = MAX_TOGETHER;
  for (const note of wanted) {
    const { content } = notebook.peek(note.path)!;
    if (!content.trim()) continue;
    const text = content.length > MAX_EACH ? `${content.slice(0, MAX_EACH)}\n\n(The rest of this note is left out, because it is very long.)` : content;
    if (text.length > room) continue;
    room -= text.length;
    notes.push({ path: note.path, content: text });
    sources.push(note);
  }
  const left = wanted.filter((note) => !note.blank).length - notes.length;
  const everything = !scope.area && !scope.notes.length;
  return everything && left > 0 ? { notes: null, sources: wanted, left: 0 } : { notes, sources, left };
}
