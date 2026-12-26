import { ArrowLeft, ArrowRight, BookOpen, Copy, FolderInput, LayoutTemplate, PencilLine, SquareArrowOutUpRight, Tag, X } from 'lucide-react';
import { useMemo } from 'react';
import type { NotePath } from '../../../shared/types.ts';
import { dirname, titleOf, titleProblem } from '../../../shared/paths.ts';
import { useCommandsHere, type Command } from '../../app/commands.ts';
import { APPLE } from '../../lib/keys.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { createNote } from '../../store/actions.ts';
import { closeTab, openNote, useTabs } from '../../store/tabs.ts';
import { askText, toast } from '../../store/ui.ts';
import { graphOf, useVault } from '../../store/vault.ts';
import { insertTemplate, templates } from './editor/complete.ts';
import { targetFor } from './editor/choices.ts';
import { duplicate } from './Header.tsx';
import { askMove } from './Mover.tsx';
import type { Session } from './session.ts';

function step(by: 1 | -1): void {
  const { tabs, last } = useTabs.getState();
  const next = tabs.at((tabs.indexOf(last ?? '') + by) % tabs.length);
  if (next) openNote(next);
}

/** The first words of a text, as a name for a note. */
const nameFrom = (text: string): string =>
  (text.trim().split('\n')[0] ?? '')
    .replace(/^[\s>]*(?:#{1,6}\s+|[-*+]\s+(?:\[.\]\s+)?|\d+[.)]\s+)?/, '')
    .replace(/[[\]*_`~=#|\\/:?"<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .trim();

/** Makes a note of the selected text and leaves a link in its place. */
async function extract(session: Session): Promise<void> {
  const range = session.state?.selection.main;
  if (!session.state || !range || range.empty) {
    toast('Select some text first. It becomes the new note.');
    return;
  }
  const { from, to } = range;
  const text = session.state.sliceDoc(from, to);
  const title = await askText({ title: 'Move the selection into a new note', label: 'Name', value: nameFrom(text), confirm: 'Create the note', check: titleProblem });
  if (!title) return;
  // A heading that became the name need not stand in the note as well.
  const [first = '', ...rest] = text.trim().split('\n');
  const body = /^#{1,6}\s/.test(first) && nameFrom(first) === title.trim() ? rest.join('\n').trim() : text.trim();
  const note = await createNote(dirname(session.path), title.trim(), `${body}\n`, { open: false });
  if (!note) return;
  if (session.state?.sliceDoc(from, to) !== text) {
    toast(`Created "${note.title}". The text here changed meanwhile, so it was left as it is.`);
    return;
  }
  const target = targetFor(note.path, session.path, graphOf(useVault.getState().notes).resolve);
  // Line breaks around the selection stay, so that the link does not run into its neighbours.
  const [before = ''] = /^\s*/.exec(text) ?? [];
  const [after = ''] = /\s*$/.exec(text) ?? [];
  const insert = `${before}[[${target === note.title ? target : `${target}|${note.title}`}]]${after}`;
  session.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length - after.length }, userEvent: 'input', scrollIntoView: true });
  session.view?.focus();
}

/** What can be done with the open note, for the palette and by keyboard. */
export function useNoteCommands(session: Session, path: NotePath, onRename: () => void, onProperty: () => void): void {
  // One string, so that the commands stay the same while other notes change.
  const names = useVault(() => templates().join('\n'));
  const commands = useMemo((): Command[] => {
    const info = () => session.info.getState();
    const ready = (): boolean => info().phase === 'ready';
    const editing = (): boolean => ready() && !info().reading && info().status.kind !== 'conflict';
    const several = (): boolean => useTabs.getState().tabs.length > 1;
    return [
      { id: 'read', title: 'Switch between reading and editing', group: 'Note', icon: BookOpen, keys: 'mod+e', words: 'preview view mode', when: ready, run: () => session.setReading(!info().reading) },
      { id: 'rename', title: 'Rename this note', group: 'Note', icon: PencilLine, keys: 'f2', words: 'title name', when: () => ready() && !ON_PHONE, run: onRename },
      { id: 'move', title: 'Move this note', group: 'Note', icon: FolderInput, keys: 'mod+shift+m', words: 'folder area file', when: () => ready() && !ON_PHONE, run: () => askMove(path) },
      { id: 'duplicate', title: 'Duplicate this note', group: 'Note', icon: Copy, words: 'copy', when: ready, run: () => duplicate(path, session.text) },
      { id: 'property', title: 'Add a property', group: 'Note', icon: Tag, words: 'front matter field tag alias', when: editing, run: onProperty },
      { id: 'extract', title: 'Move the selection into a new note', group: 'Note', icon: SquareArrowOutUpRight, words: 'extract split refactor', when: editing, run: () => extract(session) },
      ...names
        .split('\n')
        .filter((template) => template && template !== path)
        .map((template): Command => ({ id: `template:${template}`, title: `Insert the template "${titleOf(template)}"`, group: 'Note', icon: LayoutTemplate, when: editing, run: () => insertTemplate(session, template) })),
      // Option with a letter writes a character on a Mac, and Control W is free there. Elsewhere the browser keeps it.
      { id: 'close-tab', title: 'Close this tab', group: 'Note', icon: X, keys: APPLE ? 'ctrl+w' : 'alt+w', run: () => closeTab(path) },
      { id: 'next-tab', title: 'Go to the next tab', group: 'Go to', icon: ArrowRight, keys: 'ctrl+]', when: several, run: () => step(1) },
      { id: 'previous-tab', title: 'Go to the previous tab', group: 'Go to', icon: ArrowLeft, keys: 'ctrl+[', when: several, run: () => step(-1) },
    ];
  }, [session, path, names, onRename, onProperty]);
  useCommandsHere(commands);
}
