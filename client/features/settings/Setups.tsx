import { useState } from 'react';
import { isSetupName, readSetup, type Known, type Setup } from '../../../shared/talk/fast.ts';
import { titleOf } from '../../../shared/paths.ts';
import { hasWindows, windowsApp } from '../../lib/macApp.ts';
import { today } from '../../lib/time.ts';
import { updateSettings } from '../../store/actions.ts';
import { useSettings, useVault } from '../../store/vault.ts';
import { Button, TextField } from '../../ui/index.ts';
import css from './settings.module.css';

async function known(): Promise<Known> {
  const { settings, notes } = useVault.getState();
  const noteNamed = (words: string) => {
    const path = [...notes.keys()].find((one) => titleOf(one).toLowerCase() === words.toLowerCase());
    return path ? { path, title: titleOf(path) } : null;
  };
  return { today: today(), areas: settings.areas, steps: [], noteNamed, apps: hasWindows() ? await windowsApp.apps() : [], chrome: settings.talk.chrome };
}

/** A few words of one's own that open several things. The same can be said in a conversation. */
export function SetupSettings() {
  const { setups } = useSettings().talk;
  const [name, setName] = useState('');
  const [say, setSay] = useState('');
  const [problem, setProblem] = useState<{ name?: string; say?: string }>({});
  const put = (next: Setup[]): Promise<boolean> => updateSettings({ talk: { setups: next } });

  const add = async (): Promise<void> => {
    const words = await known();
    const plain = name.trim().toLowerCase();
    const found = {
      ...(!isSetupName(plain, words) && { name: 'Use one to five plain words that do not mean something already.' }),
      ...(!readSetup(say, words) && { say: 'Begin with "open", and name views, notes or apps, such as "open my calendar and Safari".' }),
    };
    setProblem(found);
    if (found.name || found.say || !(await put([...setups.filter((one) => one.name !== plain), { name: plain, say: say.trim() }]))) return;
    setName('');
    setSay('');
  };

  return (
    <div className={css.item}>
      <h3>Setups</h3>
      <p>A few words that open several things at once. You can also tell Atlas: "When I say work time, open my calendar on the monitor and today's meeting notes here."</p>
      {setups.length > 0 && (
        <ul className={css.setups}>
          {setups.map((setup) => (
            <li key={setup.name}>
              <span>
                <strong>{setup.name}</strong>
                <small>{setup.say}</small>
              </span>
              <Button size="small" variant="quiet" aria-label={`Remove ${setup.name}`} onClick={() => void put(setups.filter((one) => one !== setup))}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className={css.setup}
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <TextField label="When I say" value={name} maxLength={40} placeholder="work time" error={problem.name} onChange={(event) => setName(event.target.value)} />
        <TextField label="Do this" value={say} maxLength={200} placeholder="open my calendar and Pricing side by side" error={problem.say} onChange={(event) => setSay(event.target.value)} />
        <Button type="submit" disabled={!name.trim() || !say.trim()}>
          Add the setup
        </Button>
      </form>
    </div>
  );
}
