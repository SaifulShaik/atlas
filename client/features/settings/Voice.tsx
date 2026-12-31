import { useEffect, useState } from 'react';
import { voiceApp, type Voices, type VoiceStatus } from '../../lib/macApp.ts';
import { Button, Select, Switch } from '../../ui/index.ts';
import { Hearing } from './Hearing.tsx';
import css from './settings.module.css';

const words = ({ mic, lack, language }: VoiceStatus): string => {
  if (lack === 'old') return 'Talking out loud needs macOS 26 or newer.';
  if (lack === 'language') return 'macOS cannot turn the language of this Mac into words by itself yet.';
  if (lack === 'model') return "Apple's speech model is not on this Mac yet. The microphone button in a conversation can load it.";
  if (mic === 'no') return 'macOS does not let Atlas use the microphone. You can change that in System Settings, under Privacy & Security, Microphone.';
  return `Atlas understands ${language ?? 'you'}.${mic === 'unasked' ? ' macOS asks for the microphone when you use it for the first time.' : ''}`;
};

/** Only in the Mac app. Looking at it opens no microphone and asks for nothing. */
export function VoiceSettings() {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [voices, setVoices] = useState<Voices | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    void voiceApp.status().then(setStatus);
    void voiceApp.voices().then(setVoices);
  }, []);
  const getVoice = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    const { problem } = await voiceApp.getVoice();
    setProblem(problem);
    setVoices(await voiceApp.voices());
    setBusy(false);
    if (!problem) void voiceApp.sample();
  };
  const wake = async (on: boolean): Promise<void> => {
    if (on && status?.mic === 'unasked') await voiceApp.allow();
    const { problem } = await voiceApp.wake(on);
    setProblem(problem);
    setStatus(await voiceApp.status());
  };
  return (
    <div className={css.item}>
      <h3>Out loud</h3>
      <p>Your voice is turned into words on this Mac. It is never recorded, and it never leaves this Mac. The microphone is only open while a conversation says so.</p>
      {status && <p>{words(status)}</p>}
      {voices && voices.voices.length > 0 && (
        <>
          <Select
            label="The voice of Atlas"
            hint={voices.voices.some(({ isGood }) => isGood) ? undefined : 'These are the small voices that come with every Mac. Better ones are free: System Settings, Accessibility, and look for the voice of the system.'}
            value={voices.voice ?? ''}
            onChange={({ target }) => {
              setVoices({ ...voices, voice: target.value });
              void voiceApp.choose(target.value).then(voiceApp.sample);
            }}
          >
            {voices.voices.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
          <Button size="small" onClick={() => void voiceApp.sample()}>
            Hear it
          </Button>
          {voices.canGetHuman && (
            <>
              <p>There is a voice that sounds much more human: Kokoro, which is free and open source. It speaks on this Mac, without the internet, and needs about 400 MB of disk. The download is about 330 MB, from GitHub and npm.</p>
              <Button size="small" busy={busy} onClick={() => void getVoice()}>
                Get the human voice
              </Button>
            </>
          )}
        </>
      )}
      {typeof status?.wake === 'boolean' && (
        <>
          <Switch
            label="Wait for “Hey Atlas”"
            hint="Costs power: macOS keeps about 15% of one processor core busy for as long as a microphone is open, so the Mac gets a little warmer and the battery empties sooner. macOS shows the open microphone in the menu bar. Your Mac listens for these words by itself, and nothing is kept or sent. It rests while the screen is locked, on low power and in calls. With wireless headphones, music can sound worse meanwhile."
            checked={status.wake}
            onChange={(on) => void wake(on)}
          />
          {status.wake && (
            <Switch
              label="Only while the Mac is charging"
              hint="Plugged in with a full battery counts too. On battery the microphone stays closed, and the key and the button still work."
              checked={status.onlyPlugged !== false}
              onChange={(on) => void voiceApp.onlyPlugged(on).then(voiceApp.status).then(setStatus)}
            />
          )}
          {status.wake && status.why && <Hearing status={status} refresh={() => void voiceApp.status().then(setStatus)} />}
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}
