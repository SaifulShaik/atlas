import type { Check } from '../../../shared/talk/checkup.ts';
import { api } from '../../lib/api.ts';
import { deskApp, hasDesk, hasHome, hasVoice, homeApp, voiceApp, type VoiceStatus } from '../../lib/macApp.ts';
import { appNames, findApps } from './windows.ts';

const WHY: Partial<Record<NonNullable<VoiceStatus['why']>, string>> = {
  battery: 'I don\'t wait for "Hey Atlas" on battery. Plug your Mac in, or change that in Settings, Talk.',
  lowPower: 'I don\'t wait for "Hey Atlas" in Low Power Mode.',
  call: 'Another app uses the microphone, so I don\'t wait for "Hey Atlas" right now.',
  closed: 'I don\'t wait for "Hey Atlas" while the lid is closed.',
};

async function hearing(): Promise<Check[]> {
  const status = await voiceApp.status();
  const mic: Check =
    status.mic === 'no' ? { name: 'Hearing', state: 'broken', text: 'macOS does not let me use the microphone. Switch it on in System Settings, Privacy and Security, Microphone.' }
    : status.lack ? { name: 'Hearing', state: 'broken', text: status.lack === 'old' ? 'This macOS is too old for talking out loud.' : status.lack === 'model' ? 'The speech model is not loaded yet. Click the microphone once to load it.' : 'macOS can\'t understand speech in your language yet.' }
    : status.mic === 'unasked' ? { name: 'Hearing', state: 'off', text: 'Click the microphone once, and macOS asks whether I may listen.' }
    : { name: 'Hearing', state: 'works', text: 'The microphone and the speech model are ready.' };
  if (mic.state !== 'works') return [mic];
  const { wake, why } = status;
  const trouble = wake && why ? WHY[why] : undefined;
  return [mic, !wake ? { name: '"Hey Atlas"', state: 'off', text: 'It is switched off in Settings, Talk.' } : trouble ? { name: '"Hey Atlas"', state: 'broken', text: trouble } : { name: '"Hey Atlas"', state: 'works', text: 'It waits for its name.' }];
}

async function speaking(): Promise<Check> {
  const level = await deskApp.volume();
  return level === 0 ? { name: 'Sound', state: 'broken', text: 'The volume of your Mac is at zero, so you can\'t hear me.' } : { name: 'Sound', state: 'works', text: level === null ? 'Your loudspeaker has a knob of its own.' : `The volume is at ${level} percent.` };
}

async function greeting(): Promise<Check> {
  const { access, phone } = await homeApp.status();
  if (!phone) return { name: 'Coming home', state: 'off', text: 'Choose your phone in Settings, Talk, and I say hello when you come back.' };
  return access === 'yes' ? { name: 'Coming home', state: 'works', text: `I look out for ${phone}.` } : { name: 'Coming home', state: 'broken', text: 'macOS does not let me use Bluetooth, so I can\'t tell when you come home. Switch it on in System Settings, Privacy and Security, Bluetooth.' };
}

async function browsing(): Promise<Check[]> {
  await findApps();
  if (!appNames().length) return [];
  return [appNames().includes('Google Chrome') ? { name: 'Chrome', state: 'works', text: 'Chrome is here. Jobs in it also need the Claude extension, signed in.' } : { name: 'Chrome', state: 'off', text: 'Jobs on websites and in your email need Google Chrome with the Claude extension.' }];
}

/** Looks at everything Atlas needs, and uses none of it. What does not answer is broken too. */
export async function checkAll(): Promise<Check[]> {
  const parts: [string, Promise<Check | Check[]>][] = [
    ['The server', api.checkup()],
    ...(hasVoice() ? [['Hearing', hearing()] as [string, Promise<Check[]>]] : []),
    ...(hasDesk() ? [['Sound', speaking()] as [string, Promise<Check>]] : []),
    ...(hasHome() ? [['Coming home', greeting()] as [string, Promise<Check>]] : []),
    ['Chrome', browsing()],
  ];
  const found = await Promise.all(parts.map(([name, part]) => part.catch((): Check => ({ name, state: 'broken', text: `${name} does not answer. Quit Atlas and open it again.` }))));
  return found.flat();
}
