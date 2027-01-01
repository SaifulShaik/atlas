import { Fragment } from 'react';
import type { CheckIn } from '../../../shared/talk/checkin.ts';
import { commandKeys } from '../../app/commands.ts';
import { hasBuddy, hasDesk, hasHome, hasVoice, hasWindows } from '../../lib/macApp.ts';
import { updateSettings } from '../../store/actions.ts';
import { toggleTalk } from '../../store/ui.ts';
import { useSettings } from '../../store/vault.ts';
import { Button, Kbd, Switch, TextField } from '../../ui/index.ts';
import { HomeSettings } from './Home.tsx';
import { CheckupSettings } from './Checkup.tsx';
import { MemorySettings } from './Memory.tsx';
import { OrderSettings } from './Orders.tsx';
import { OutsideSettings } from './Outside.tsx';
import { save } from './save.ts';
import { SavedField } from './SavedField.tsx';
import css from './settings.module.css';
import { BuddySettings } from './Buddy.tsx';
import { AccountSettings } from './Accounts.tsx';
import { ChromeSettings } from './Chrome.tsx';
import { SetupSettings } from './Setups.tsx';
import { UsageSettings } from './Usage.tsx';
import { VoiceSettings } from './Voice.tsx';

const modelProblem = (model: string): string | null => (/^[\w.:[\]-]{0,80}$/.test(model) ? null : 'Use letters, numbers, dots and dashes.');

const TIMES: { kind: CheckIn; label: string; hint: string; usual: string }[] = [
  { kind: 'morning', label: 'Ask in the morning', hint: 'Says what is on today and asks what matters most.', usual: '07:30' },
  { kind: 'evening', label: 'Ask in the evening', hint: 'Asks how the day was, what you did of your routine and what you learned, and writes it into the note of the day.', usual: '20:30' },
];

export function TalkSettings() {
  const { talk } = useSettings();
  return (
    <>
      <div className={css.item}>
        <h3>The conversation</h3>
        <p>
          Say or type what is on your mind, and Atlas puts it where it belongs. Clear words such as "What's next?" are understood on this computer and cost nothing. Everything else goes to your own Claude Code, together with the names of your notes and the beginnings of the few that fit.
        </p>
        <p className={css.line}>
          <Button size="small" onClick={toggleTalk}>
            Talk to Atlas
          </Button>
          <Kbd keys={commandKeys('talk')!} />
        </p>
      </div>
      <CheckupSettings />
      {hasVoice() ? <VoiceSettings /> : <p className={css.hint}>Talking out loud works in the Atlas app on a Mac.</p>}
      {hasBuddy() && <BuddySettings />}
      <div className={css.item}>
        <h3>Check-ins</h3>
        <p>At these times a small question waits in the corner. Nothing listens until you say yes.</p>
        {TIMES.map(({ kind, label, hint, usual }) => (
          <Fragment key={kind}>
            <Switch label={label} hint={hint} checked={talk[kind] !== null} onChange={(on) => void updateSettings({ talk: { [kind]: on ? usual : null } })} />
            {talk[kind] !== null && <TextField label={`Time in the ${kind}`} type="time" value={talk[kind]!} onChange={({ target }) => target.value && void updateSettings({ talk: { [kind]: target.value } })} />}
          </Fragment>
        ))}
      </div>
      {hasDesk() && <OrderSettings />}
      <OutsideSettings />
      <MemorySettings />
      {hasHome() && <HomeSettings />}
      <AccountSettings />
      {hasWindows() && <ChromeSettings />}
      <SetupSettings />
      <UsageSettings />
      <SavedField
        label="Model for talking"
        hint="A quick one answers sooner and costs less. Leave this empty for the model that Claude Code uses by default."
        placeholder="Default"
        value={talk.model}
        maxLength={80}
        check={modelProblem}
        save={(text) => save({ talk: { model: text } })}
      />
    </>
  );
}
