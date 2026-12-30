import { useState } from 'react';
import { profileFolder } from '../../../shared/talk/chrome.ts';
import type { ChromeProfile } from '../../../shared/types.ts';
import { windowsApp } from '../../lib/macApp.ts';
import { updateSettings } from '../../store/actions.ts';
import { useSettings } from '../../store/vault.ts';
import { Button, TextField } from '../../ui/index.ts';
import css from './settings.module.css';

/** Other profiles of Chrome that open by a name. macOS keeps the list of them from other apps, so the path is pasted. */
export function ChromeSettings() {
  const { chrome } = useSettings().talk;
  const [name, setName] = useState('');
  const [path, setPath] = useState('');
  const [problem, setProblem] = useState<string>();
  const [failed, setFailed] = useState(false);
  const put = (next: ChromeProfile[]): Promise<boolean> => updateSettings({ talk: { chrome: next } });
  const add = async (): Promise<void> => {
    const folder = profileFolder(path);
    if (!folder) return setProblem('It should end in "Default" or in "Profile" and a number.');
    setProblem(undefined);
    const plain = name.trim().toLowerCase();
    if (!(await put([...chrome.filter((one) => one.name !== plain), { name: plain, folder }]))) return;
    setName('');
    setPath('');
  };
  return (
    <div className={css.item}>
      <h3>Chrome profiles</h3>
      <p>Say "Open my school Chrome", and the window of that profile opens. In that profile, open a new tab, go to chrome://version and copy the line "Profile Path". Atlas can open the window, but it reads and clicks only in the profile where the Claude extension is connected.</p>
      {chrome.length > 0 && (
        <ul className={css.setups}>
          {chrome.map((one) => (
            <li key={one.name}>
              <span>
                <strong>{one.name}</strong>
                <small>{one.folder}</small>
              </span>
              <Button size="small" aria-label={`Open ${one.name}`} onClick={() => void windowsApp.chrome(one.folder).catch(() => false).then((isOpen) => setFailed(!isOpen))}>
                Open
              </Button>
              <Button size="small" variant="quiet" aria-label={`Remove ${one.name}`} onClick={() => void put(chrome.filter((other) => other !== one))}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {failed && <p role="alert">Chrome did not open. Is it installed on this Mac?</p>}
      <form
        className={css.setup}
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <TextField label="I call this profile" value={name} maxLength={30} placeholder="school" autoComplete="off" onChange={({ target }) => setName(target.value)} />
        <TextField label="Profile path" value={path} maxLength={400} placeholder="…/Google/Chrome/Profile 2" autoComplete="off" error={problem} onChange={({ target }) => setPath(target.value)} />
        <Button type="submit" disabled={!name.trim() || !path.trim()}>
          Add the profile
        </Button>
      </form>
    </div>
  );
}
