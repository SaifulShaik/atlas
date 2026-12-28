import { CalendarDays, Copy, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PhoneAccess, PhoneDevice, PhoneReminders, PhoneStatus } from '../../../shared/types.ts';
import { api, messageOf } from '../../lib/api.ts';
import { timeAgo } from '../../lib/time.ts';
import { plural } from '../../lib/words.ts';
import { ofWorkspace } from '../../lib/workspace.ts';
import { loadPhone, setPhone, usePhone } from '../../store/phone.ts';
import { confirm, toast } from '../../store/ui.ts';
import { useVault } from '../../store/vault.ts';
import { useKind, useWorkspaces } from '../../store/workspaces.ts';
import { Button, Problem, Skeleton, Switch, TextField } from '../../ui/index.ts';
import css from './phone.module.css';
import { Qr } from './Qr.tsx';

/** Sends a change and shows what is true afterwards. */
function useChange(): { busy: boolean; problem: string | null; change: (work: () => Promise<PhoneStatus>) => Promise<void> } {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const change = async (work: () => Promise<PhoneStatus>): Promise<void> => {
    setBusy(true);
    setProblem(null);
    await work().then(setPhone, (error: unknown) => setProblem(messageOf(error)));
    setBusy(false);
  };
  return { busy, problem, change };
}

export default function PhoneSettings() {
  const phone = usePhone((state) => state.phone);
  const demo = useVault((state) => state.info.demo);
  useEffect(() => void loadPhone(), []);
  if (demo) return <p className={css.hint}>This is a sample company. In your own workspace you can get reminders on your phone here, and open Atlas on it.</p>;
  if (!phone) return <Skeleton lines={4} label="Asking about the phone" />;
  return (
    <>
      <Reminders reminders={phone.reminders} />
      <Access access={phone.access} />
    </>
  );
}

function Reminders({ reminders }: { reminders: PhoneReminders }) {
  const { able, on, tasks, routine, events, time, count, list, account, checkedAt, problem } = reminders;
  const { busy, problem: failed, change } = useChange();
  const [wanted, setWanted] = useState<string | null>(null);
  const personal = useKind() === 'personal';
  const isCloud = account === null || /icloud/i.test(account);
  const saveTime = (): void => {
    if (wanted && wanted !== time) void change(() => api.setPhoneReminders({ time: wanted }));
    setWanted(null);
  };
  return (
    <div className={css.part}>
      <h3>Reminders on your phone</h3>
      <p className={css.hint}>
        Atlas can put coming payments, ends of trials and last days to cancel into Apple Reminders, in a list called "{list}". iCloud brings them to your iPhone, and they ring there also when this Mac sleeps. Names and prices go through iCloud then. Only this {personal ? 'personal' : 'business'} workspace is meant.
      </p>
      <Switch
        label="Put reminders into Apple Reminders"
        hint={able ? 'macOS asks once if Atlas may do this.' : 'This works only in the Mac app. You have Atlas open in a browser.'}
        checked={on}
        disabled={busy || (!able && !on)}
        onChange={(next) => void change(() => api.setPhoneReminders({ on: next }))}
      />
      <Switch label="Also tasks with a date" checked={tasks} disabled={busy} onChange={(next) => void change(() => api.setPhoneReminders({ tasks: next }))} />
      <Switch label="Also events" hint="When they begin." checked={events} disabled={busy} onChange={(next) => void change(() => api.setPhoneReminders({ events: next }))} />
      <Switch label="Also steps of your routine" hint="Those with a time, for the next seven days." checked={routine} disabled={busy} onChange={(next) => void change(() => api.setPhoneReminders({ routine: next }))} />
      <div className={css.time}>
        <TextField type="time" label="Time of day" hint="For everything without a time of its own." value={wanted ?? time} onChange={(event) => setWanted(event.target.value)} onBlur={saveTime} onKeyDown={(event) => event.key === 'Enter' && saveTime()} />
      </div>
      {(failed ?? problem) && <Problem>{failed ?? problem}</Problem>}
      {on && !problem && checkedAt !== null && (
        <p className={css.hint} role="status">
          {count ? `${plural(count, 'reminder')} in the list "${list}"${account ? ` of ${account}` : ''}` : 'Nothing to remind of in the next weeks'}. Last checked {timeAgo(checkedAt)}.
        </p>
      )}
      {on && !isCloud && <p className={css.hint}>This list is not in iCloud, so it may not reach your iPhone. Switch on Reminders in System Settings, under your name, iCloud. Then switch this off and on again.</p>}
      <h4>For other phones and calendars</h4>
      <p className={css.hint}>
        A calendar file has the same reminders{count > 0 && ` (${count})`}, each with an alarm. It is a copy and does not update itself. Save and import it again when something has changed: what is already there is updated then, in calendars that support it.
      </p>
      <Button icon={CalendarDays} onClick={saveFile}>
        Save calendar file
      </Button>
    </div>
  );
}

/** The browser and the Mac app ask where to put it. */
function saveFile(): void {
  const link = document.createElement('a');
  link.href = ofWorkspace('/api/phone/calendar');
  link.download = '';
  link.click();
}

function Access({ access }: { access: PhoneAccess }) {
  const { on, home, fingerprint, problem, devices } = access;
  const { busy, problem: failed, change } = useChange();
  return (
    <div className={css.part}>
      <h3>Atlas on your phone</h3>
      <p className={css.hint}>
        Open Atlas in the browser of your phone. It works only while Atlas runs on this computer and both are in the same Wi-Fi. A phone can read, write and tick things off in the workspace it was connected to. It cannot change settings, move or delete notes, or start skills.
      </p>
      <Switch label="Let connected phones in" hint="Use this at home or in the office, not in a café or a hotel." checked={on} disabled={busy} onChange={(next) => void change(() => api.setPhoneAccess(next))} />
      {(failed ?? problem) && <Problem action={problem && on ? <Button onClick={() => void change(() => api.setPhoneAccess(true))}>Open it here</Button> : undefined}>{failed ?? problem}</Problem>}
      {home && fingerprint && <Connect home={home} fingerprint={fingerprint} waitingUntil={access.waitingUntil} />}
      {(on || devices.length > 0) && <Phones devices={devices} />}
    </div>
  );
}

function Connect({ home, fingerprint, waitingUntil }: { home: string; fingerprint: string; waitingUntil: number | null }) {
  const [code, setCode] = useState<{ url: string; until: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // It was used, it ended, or another page of Atlas made a new one.
  const shown = code && code.until === waitingUntil ? code : null;

  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => setCode(null), code.until - Date.now());
    return () => {
      clearTimeout(timer);
      // Nobody looks at it any more, so it need not work any more. A newer one stays.
      if (usePhone.getState().phone?.access.waitingUntil === code.until) void api.closePhoneCode().catch(() => {});
    };
  }, [code]);

  const make = async (): Promise<void> => {
    setProblem(null);
    await api.newPhoneCode().then(
      (made) => {
        setCode(made);
        void loadPhone();
      },
      (error: unknown) => setProblem(messageOf(error)),
    );
  };
  const copy = (): void =>
    void navigator.clipboard.writeText(code!.url).then(
      () => toast('Copied the link. It works once.'),
      () => toast('The browser did not allow copying.', { kind: 'error' }),
    );

  if (!shown) {
    return (
      <>
        <Button variant="primary" icon={Smartphone} onClick={() => void make()}>
          Connect a phone
        </Button>
        {problem && <Problem>{problem}</Problem>}
      </>
    );
  }
  return (
    <div className={css.code}>
      <Qr text={shown.url} label="QR code to connect a phone" />
      <div>
        <ol className={css.steps}>
          <li>Scan the code with the camera of your phone. It works once, for five minutes.</li>
          <li>The phone warns that it does not know this computer. That is expected once: Atlas made the certificate itself. Open its details there and compare the SHA-256 fingerprint. Go on only if it is the same.</li>
          <li>Press Connect on the phone. If it asks for the code then, copy the link here and paste it there.</li>
        </ol>
        <p>
          Fingerprint of this computer
          <br />
          <code className={css.fingerprint}>{fingerprint}</code>
        </p>
        <p className={css.hint}>
          Address: <code className={css.fingerprint}>{home}</code>
        </p>
        <div className={css.buttons}>
          <Button icon={Copy} onClick={copy}>
            Copy the link
          </Button>
          <Button variant="quiet" onClick={() => setCode(null)}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}

async function remove({ id, name }: PhoneDevice): Promise<void> {
  if (!(await confirm({ title: `Remove "${name}"?`, body: 'It cannot open Atlas any more. What it has already shown may still be on its screen.', confirm: 'Remove' }))) return;
  await api.removePhone(id).then(
    (phone) => {
      setPhone(phone);
      toast(`"${name}" is removed.`);
    },
    (error: unknown) => toast(messageOf(error), { kind: 'error' }),
  );
}

function Phones({ devices }: { devices: PhoneDevice[] }) {
  const here = useVault((state) => state.info);
  const list = useWorkspaces((state) => state.list);
  const nameOf = (id: string): string => (id === here.workspace ? here.name : (list.find((one) => one.id === id)?.name ?? 'another workspace'));
  if (!devices.length) return <p className={css.hint}>No phone is connected yet.</p>;
  return (
    <>
      <h4>Connected phones</h4>
      <ul className={css.phones}>
        {devices.map((device) => (
          <li key={device.id}>
            <span>{device.name}</span>
            <small>
              Sees {nameOf(device.workspace)}. Last here {timeAgo(device.seen)}.
            </small>
            <Button size="small" aria-label={`Remove ${device.name}`} onClick={() => void remove(device)}>
              Remove
            </Button>
          </li>
        ))}
      </ul>
      <p className={css.hint}>A phone that stays away for 60 days has to be connected again.</p>
    </>
  );
}
