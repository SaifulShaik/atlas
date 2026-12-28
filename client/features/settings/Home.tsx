import { useEffect, useState } from 'react';
import { homeApp, type FoundPhone, type HomeStatus } from '../../lib/macApp.ts';
import { Button, Select, Switch } from '../../ui/index.ts';
import { SavedField } from './SavedField.tsx';
import css from './settings.module.css';

const DENIED = 'macOS does not let Atlas use Bluetooth. You can change that in System Settings, under Privacy & Security, Bluetooth.';
const NONE = 'No phone was found. Switch Bluetooth on, unlock the phone, hold it next to this Mac and try again.';

const where = ({ isNear, seen }: HomeStatus): string =>
  isNear ? 'It is near right now.' : seen === null ? 'Atlas has not heard it since it was opened.' : `Atlas heard it ${seen < 1 ? 'a moment' : seen === 1 ? 'a minute' : seen < 120 ? `${seen} minutes` : `${Math.round(seen / 60)} hours`} ago.`;

/** Only in the Mac app. Looking at it asks for nothing. */
export function HomeSettings() {
  const [status, setStatus] = useState<HomeStatus | null>(null);
  const [phones, setPhones] = useState<FoundPhone[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => void homeApp.status().then(setStatus), []);
  if (!status) return null;

  const find = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    const found = await homeApp.phones();
    setPhones(found.phones);
    setProblem(found.problem ?? (found.phones.length ? null : NONE));
    setStatus(await homeApp.status());
    setBusy(false);
  };
  const choose = async (phone: FoundPhone | null): Promise<void> => {
    setPhones([]);
    setStatus(await homeApp.choose(phone));
  };

  return (
    <div className={css.item}>
      <h3>When you come home</h3>
      <p>
        Your Mac notices when your phone comes near and says hello. Say “I'm going for a run” before you leave, and it asks how the run was. It listens for the Bluetooth signal of the phone you choose, for a few seconds at a time. It knows no places and keeps no history, and nothing leaves this Mac.
      </p>
      <SavedField label="What Atlas calls you" value={status.name} maxLength={40} check={(name) => (name ? null : 'Type a name.')} save={async (name) => (setStatus(await homeApp.call(name)), null)} />
      {status.phone ? (
        <>
          <p role="status">
            Greets you with {status.phone}. {status.access === 'no' ? DENIED : where(status)}
          </p>
          <p className={css.line}>
            <Button size="small" onClick={() => void homeApp.sample()}>
              Hear the greeting
            </Button>
            <Button size="small" variant="quiet" onClick={() => void homeApp.status().then(setStatus)}>
              Look again
            </Button>
            <Button size="small" variant="quiet" onClick={() => void choose(null)}>
              Stop greeting me
            </Button>
          </p>
          <Select label="How near" hint="Walls and pockets make a signal weaker, so these are only about right." value={status.reach} onChange={({ target }) => void homeApp.reach(target.value as HomeStatus['reach']).then(setStatus)}>
            <option value="desk">At the desk, about 2 metres</option>
            <option value="room">In the same room, about 5 metres</option>
            <option value="home">As far as it can be heard, about 10 metres</option>
          </Select>
          <Switch
            label="Stay awake while I am out"
            hint="A sleeping Mac cannot notice you. The screen still goes dark. Only while the Mac is charging, for up to 12 hours, and not with the lid closed."
            checked={status.staysAwake}
            onChange={(on) => void homeApp.stayAwake(on).then(setStatus)}
          />
        </>
      ) : (
        <>
          <p>To choose your phone, unlock it and hold it next to this Mac. It should be signed in to the same Apple account or paired in the Bluetooth settings, or this Mac loses track of it after a while. macOS asks for Bluetooth the first time.</p>
          <p className={css.line}>
            <Button size="small" busy={busy} onClick={() => void find()}>
              Find my phone
            </Button>
          </p>
        </>
      )}
      {phones.length > 0 && (
        <>
          <p>The nearest one is first. Which one is yours?</p>
          <p className={css.line}>
            {phones.map((phone) => (
              <Button key={phone.id} size="small" onClick={() => void choose(phone)}>
                {phone.name}
              </Button>
            ))}
          </p>
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}
