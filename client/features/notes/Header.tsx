import { BookOpen, ChevronDown, Ellipsis, Hammer, PanelRight, PencilLine, Play } from 'lucide-react';
import type { NoteMeta, NotePath } from '../../../shared/types.ts';
import { dirname, inFolder, join, stripMd, titleOf } from '../../../shared/paths.ts';
import { splitFrontMatter } from '../../../shared/parse.ts';
import { commandKeys } from '../../app/commands.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { createNote, showInBrain, trashNote } from '../../store/actions.ts';
import { openNote } from '../../store/tabs.ts';
import { openRun, toast } from '../../store/ui.ts';
import { useNote, useSettings, useVault } from '../../store/vault.ts';
import { A, AreaDot, Button, IconButton, Menu, type MenuEntry } from '../../ui/index.ts';
import css from './header.module.css';
import { askMove } from './Mover.tsx';
import { useInfo, type Session } from './session.ts';

interface HeaderProps {
  session: Session;
  path: NotePath;
  panelOpen: boolean;
  onPanel: () => void;
  onRename: () => void;
  onProperty: () => void;
}

/** Where the note lives, whether it is saved, and what can be done with it. */
export function Header({ session, path, panelOpen, onPanel, onRename, onProperty }: HeaderProps) {
  const note = useNote(path);
  const { phase, reading } = useInfo(session, (info) => info);
  const skill = typeof note?.props.skill === 'string' ? note.props.skill.trim() : '';
  const ready = phase === 'ready';
  return (
    <header className={css.header}>
      <Crumbs path={path} area={note?.area ?? null} />
      {ready && <Saved session={session} />}
      <div className={css.actions}>
        {ready && (
          <>
            {ON_PHONE ? null : skill ? (
              <Button variant="primary" size="small" icon={Play} onClick={() => openRun({ skillId: skill, notePath: path, instruction: splitFrontMatter(session.text).body.trim() })}>
                Run this playbook
              </Button>
            ) : (
              <Button variant="quiet" size="small" icon={Hammer} className={css.skill} aria-label="Use a skill" onClick={() => openRun({ notePath: path })}>
                <span>Use a skill</span>
              </Button>
            )}
            <IconButton
              label={reading ? 'Edit the note' : 'Read the note'}
              icon={reading ? PencilLine : BookOpen}
              keys={commandKeys('read')}
              onClick={() => session.setReading(!reading)}
            />
          </>
        )}
        {note && (
          <Menu label="More for this note" align="end" entries={() => noteMenu(note, session, onRename, onProperty)}>
            <IconButton label="More for this note" icon={Ellipsis} />
          </Menu>
        )}
        <IconButton label={panelOpen ? 'Hide the side panel' : 'Show the side panel'} icon={PanelRight} keys={commandKeys('side-panel')} aria-expanded={panelOpen} onClick={onPanel} />
      </div>
    </header>
  );
}

/** Every folder on the way to the note. The area opens its page, deeper folders list what is in them. */
function Crumbs({ path, area: areaId }: { path: NotePath; area: NoteMeta['area'] }) {
  const { areas } = useSettings();
  const folder = dirname(path);
  const area = areas.find((one) => one.id === areaId);
  const names = (area ? folder.slice(area.folder.length + 1) : folder).split('/').filter(Boolean);
  return (
    <nav aria-label="Folder of this note" className={css.crumbs}>
      {area && (
        <A to={{ view: 'company', area: area.id }} className={css.crumb}>
          <AreaDot id={area.id} />
          <span className="truncate">{area.name}</span>
        </A>
      )}
      {!folder && <span className={css.top}>Top folder</span>}
      {names.map((name, i) => {
        const full = join(area?.folder ?? '', ...names.slice(0, i + 1));
        return (
          <span key={full} className={css.step}>
            {(area || i > 0) && (
              <span className={css.slash} aria-hidden>
                /
              </span>
            )}
            <Menu label={`Notes in ${name}`} entries={() => folderMenu(full, path)}>
              <button type="button" className={css.crumb}>
                <span className="truncate">{name}</span>
                <ChevronDown size={13} strokeWidth={1.75} aria-hidden />
              </button>
            </Menu>
          </span>
        );
      })}
    </nav>
  );
}

const MOST = 40;

function folderMenu(folder: string, current: NotePath): MenuEntry[] {
  const paths = [...useVault.getState().notes.keys()].filter((path) => inFolder(path, folder)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return [
    { label: 'New note here', run: () => createNote(folder, 'Untitled', '', { newTab: true }) },
    '-',
    ...paths.slice(0, MOST).map((path) => ({ label: stripMd(path.slice(folder.length + 1)), checked: path === current, run: () => openNote(path) })),
    paths.length > MOST && { heading: `and ${paths.length - MOST} more` },
  ];
}

async function copy(text: string, what: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(`Copied ${what}.`);
  } catch {
    toast('The browser did not allow copying.', { kind: 'error' });
  }
}

export const copyLink = (path: NotePath): Promise<void> => copy(`[[${titleOf(path)}]]`, `a link to "${titleOf(path)}"`);

export const duplicate = (path: NotePath, content: string): Promise<unknown> => createNote(dirname(path), `${titleOf(path)} copy`, content, { newTab: true });

export async function makeTemplate(path: NotePath, content: string): Promise<void> {
  const note = await createNote(useVault.getState().settings.folders.templates, titleOf(path), content, { open: false });
  if (note) toast(`"${titleOf(note.path)}" is a template now. Press / in a note to insert it.`, { action: { label: 'Open', run: () => openNote(note.path, { newTab: true }) } });
}

function noteMenu(note: NoteMeta, session: Session, onRename: () => void, onProperty: () => void): MenuEntry[] {
  const { path } = note;
  return [
    !ON_PHONE && { label: 'Rename', keys: commandKeys('rename'), run: onRename },
    { label: 'Add a property', run: onProperty },
    !ON_PHONE && { label: 'Move to…', keys: commandKeys('move'), run: () => askMove(path) },
    { label: 'Duplicate', run: () => duplicate(path, session.text) },
    { label: 'Make a template', run: () => makeTemplate(path, session.text) },
    '-',
    { label: 'Show in the brain', run: () => showInBrain(path) },
    { label: 'Copy link', run: () => copyLink(path) },
    !ON_PHONE && '-',
    !ON_PHONE && { label: 'Move to the trash', danger: true, run: () => trashNote(path) },
  ];
}

/** Says in words whether the text is on disk. Problems get their own line above the text. */
function Saved({ session }: { session: Session }) {
  const kind = useInfo(session, ({ status }) => status.kind);
  const words = kind === 'saved' ? 'Saved' : kind === 'changed' || kind === 'saving' ? 'Saving' : 'Not saved';
  return (
    <span className={css.saved} data-state={words}>
      {words}
    </span>
  );
}
