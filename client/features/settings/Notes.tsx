import { titleProblem } from '../../../shared/paths.ts';
import type { Settings } from '../../../shared/types.ts';
import { moveNote, updateSettings } from '../../store/actions.ts';
import { toast } from '../../store/ui.ts';
import { useSettings, useVault } from '../../store/vault.ts';
import { Button, Segments, Switch } from '../../ui/index.ts';
import { save } from './save.ts';
import { SavedField } from './SavedField.tsx';
import css from './settings.module.css';

type FolderKey = keyof Settings['folders'];

const FOLDERS: { key: FolderKey; label: string; hint: string }[] = [
  { key: 'inbox', label: 'Inbox', hint: 'For quick thoughts that wait to be sorted.' },
  { key: 'daily', label: 'Daily notes', hint: 'One note for each day.' },
  { key: 'templates', label: 'Templates', hint: 'Notes to start other notes from.' },
  { key: 'files', label: 'Pictures and files', hint: 'New ones go here. Older ones stay where they are, so links to them keep working.' },
];

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

function folderProblem(key: FolderKey, name: string): string | null {
  if (!name) return 'Give the folder a name.';
  const { areas, folders } = useVault.getState().settings;
  const area = areas.find((other) => same(other.folder, name));
  if (area) return `The area "${area.name}" uses this folder.`;
  if (FOLDERS.some((other) => other.key !== key && same(folders[other.key], name))) return 'Another setting uses this folder.';
  return titleProblem(name);
}

/** Uses the folder with this name. When there is none, the folder of now gets the name, so its notes come along. */
async function changeFolder(key: FolderKey, to: string): Promise<string | null> {
  const { settings, folders } = useVault.getState();
  const from = settings.folders[key];
  const exists = (name: string): boolean => folders.some((folder) => same(folder, name));
  const move = key !== 'files' && exists(from) && (!exists(to) || same(from, to));
  if (move && !(await moveNote(from, to, { quiet: true }))) return 'The folder could not be renamed.';
  const failed = await save({ folders: { [key]: to } });
  if (failed) {
    if (move) await moveNote(to, from, { quiet: true });
    return failed;
  }
  toast(move ? `Renamed the folder "${from}" to "${to}".` : `Atlas now uses the folder "${to}".`, {
    action: {
      label: 'Undo',
      run: async () => {
        if (move && !(await moveNote(to, from, { quiet: true }))) return;
        await updateSettings({ folders: { [key]: from } });
      },
    },
  });
  return null;
}

/** The page got its rules about pictures from the web when it loaded, so a change needs a new load. */
const allowedAtStart = (): boolean => (allowed ??= useVault.getState().settings.remoteImages);
let allowed: boolean | undefined;

export function NoteSettings() {
  const { folders, editor, remoteImages } = useSettings();
  const needsReload = remoteImages && !allowedAtStart();
  return (
    <>
      <div className={css.item}>
        <h3>Folders</h3>
        <p className={css.hint}>A new name renames the folder. If you already have a folder with that name, Atlas uses it as it is.</p>
        <div className={css.folders}>
          {FOLDERS.map(({ key, label, hint }) => (
            <SavedField key={key} label={label} hint={hint} value={folders[key]} maxLength={120} check={(name) => folderProblem(key, name)} save={(name) => changeFolder(key, name)} />
          ))}
        </div>
      </div>
      <Switch label="Check spelling" hint="Your browser marks words it does not know." checked={editor.spellcheck} onChange={(spellcheck) => void updateSettings({ editor: { spellcheck } })} />
      <div className={css.item}>
        <h3>Text width</h3>
        <Segments
          label="Text width"
          value={editor.wide ? 'wide' : 'normal'}
          options={[
            { value: 'normal', label: 'Easy to read' },
            { value: 'wide', label: 'Wide' },
          ]}
          onChange={(value) => void updateSettings({ editor: { wide: value === 'wide' } })}
        />
      </div>
      <Switch
        label="Load pictures from the web"
        hint="When a note shows a picture from a website, that website learns when you open the note and your internet address. While this is off, Atlas shows a link instead. Pictures in your own folder always work."
        checked={remoteImages}
        onChange={(on) => {
          allowedAtStart();
          void updateSettings({ remoteImages: on });
        }}
      />
      <div className={css.line} role="status">
        {needsReload && (
          <>
            Pictures from the web appear after the page loads again.
            <Button size="small" onClick={() => location.reload()}>
              Reload the page
            </Button>
          </>
        )}
      </div>
    </>
  );
}

export function BrainSettings() {
  const { spin, labels, showSkills, showDefects } = useSettings().brain;
  return (
    <>
      <div className={css.item}>
        <h3>Names in the brain</h3>
        <Segments
          label="Names in the brain"
          value={labels}
          options={[
            { value: 'none', label: 'None' },
            { value: 'few', label: 'The most important' },
            { value: 'all', label: 'All that fit' },
          ]}
          onChange={(value) => void updateSettings({ brain: { labels: value } })}
        />
      </div>
      <Switch label="Let the brain turn by itself" hint="For a few moments after you open or touch it. Then it rests, so your computer stays cool. It never turns when your computer asks for less motion." checked={spin} onChange={(on) => void updateSettings({ brain: { spin: on } })} />
      <Switch label="Show what is wrong in red" hint="An area gets redder the more is wrong in it. The names of the areas say how many things that are." checked={showDefects} onChange={(on) => void updateSettings({ brain: { showDefects: on } })} />
      <Switch label="Show skills" hint="As points in the cerebellum, at the back." checked={showSkills} onChange={(on) => void updateSettings({ brain: { showSkills: on } })} />
    </>
  );
}
