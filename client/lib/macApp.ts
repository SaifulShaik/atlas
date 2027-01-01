import type { Where } from '../../shared/talk/where.ts';
import { WORKSPACE } from './workspace.ts';

/** What the Mac app offers its page. A browser has none of it, and neither has a phone. */
interface Way {
  postMessage: (order: object) => Promise<unknown>;
}
interface MacWindow {
  webkit?: { messageHandlers?: Record<string, Way | undefined> };
}

const wayTo = (name: string): Way | undefined => (window as MacWindow).webkit?.messageHandlers?.[name];

/** Why nobody can talk out loud on this Mac: macOS is too old, does not know the language, or has no model for it yet. */
export type Lack = 'old' | 'language' | 'model';
export interface VoiceStatus {
  mic: 'yes' | 'no' | 'unasked';
  lack: Lack | null;
  /** Such as "English (Canada)". */
  language: string | null;
  /** Whether it waits for "Hey Atlas". Null while that cannot be chosen. */
  wake: boolean | null;
  /** It waits only while the Mac is plugged in. */
  onlyPlugged?: boolean;
  /** Whether it would hear the name right now, and if not, why. */
  why?: 'hears' | 'off' | 'battery' | 'lowPower' | 'call' | 'closed' | null;
  /** So many ways to say the name it has learned from this person. */
  learned?: number;
}
export interface Voices {
  voices: { id: string; name: string; isGood: boolean }[];
  voice: string | null;
  /** There is a voice that sounds human, and it is not on this Mac yet. */
  canGetHuman?: boolean;
}
/** What the app tells the page while somebody talks. */
export type VoiceNews =
  | { kind: 'state'; state: 'resting' | 'starting' | 'listening' | 'thinking' | 'speaking' }
  | { kind: 'words' | 'turn' | 'problem' | 'saying' | 'timer'; text: string }
  | { kind: 'level'; level: number }
  | { kind: 'cut' }
  | { kind: 'tried'; text: string; isCall: boolean }
  | { kind: 'ended'; why: string };

export const hasVoice = (): boolean => !!wayTo('atlasVoice');
const order = <T>(body: object): Promise<T> => wayTo('atlasVoice')?.postMessage(body) as Promise<T>;

export const voiceApp = {
  /** Asks nobody for anything. */
  status: () => order<VoiceStatus>({ do: 'status' }),
  /** macOS asks for the microphone, once. Only after a click. */
  allow: () => order<VoiceStatus>({ do: 'allow' }),
  /** Apple's model for the language. Only after a click. */
  download: () => order<{ problem: string | null }>({ do: 'download' }),
  begin: (hints: string[]) => order<{ problem: string | null }>({ do: 'begin', hints }),
  end: () => order({ do: 'end' }),
  say: (text: string) => order({ do: 'say', text }),
  hush: () => order({ do: 'hush' }),
  rest: () => order({ do: 'rest' }),
  voices: () => order<Voices>({ do: 'voices' }),
  /** Loads the human voice, about 330 MB. Only after a click. */
  getVoice: () => order<{ problem: string | null }>({ do: 'getVoice' }),
  choose: (voice: string) => order({ do: 'choose', voice }),
  wake: (on: boolean) => order<{ problem: string | null }>({ do: 'wake', on }),
  onlyPlugged: (on: boolean) => order({ do: 'onlyPlugged', on }),
  /** Shows what it hears, as news, and starts no conversation. */
  tryWake: (on: boolean) => order<{ problem: string | null }>({ do: 'tryWake', on }),
  /** These words were a "Hey Atlas". Not done for words that everybody says all day. */
  learn: (text: string) => order<{ done: boolean }>({ do: 'learn', text }),
  forget: () => order({ do: 'forget' }),
  sample: () => order({ do: 'sample' }),
};

export function onVoiceNews(hear: (news: VoiceNews) => void): () => void {
  const listen = (event: Event): void => hear((event as CustomEvent<VoiceNews>).detail);
  addEventListener('atlas:voice', listen);
  return () => removeEventListener('atlas:voice', listen);
}

/** What the Mac knows about somebody who comes home with their phone. */
export interface HomeStatus {
  /** Whether macOS lets Atlas use Bluetooth. */
  access: 'yes' | 'no' | 'unasked';
  /** Name of the chosen phone. Without one, all of this is off. */
  phone: string | null;
  isNear: boolean;
  /** Minutes since it was heard. Null when it was not since Atlas was opened. */
  seen: number | null;
  reach: 'desk' | 'room' | 'home';
  /** What to call the person. */
  name: string;
  staysAwake: boolean;
}
export interface FoundPhone {
  id: string;
  name: string;
  /** How loud it is here: about -40 on the desk, -90 far away. */
  signal: number;
}

export const hasHome = (): boolean => !isSideWindow && !!wayTo('atlasHome');
const tell = <T = HomeStatus>(body: object): Promise<T> => wayTo('atlasHome')?.postMessage(body) as Promise<T>;

export const homeApp = {
  /** Asks nobody for anything. */
  status: () => tell({ do: 'status' }),
  /** Listens for ten seconds. macOS asks for Bluetooth the first time, so only after a click. */
  phones: () => tell<{ phones: FoundPhone[]; problem: string | null }>({ do: 'phones' }),
  choose: (phone: FoundPhone | null) => tell({ do: 'choose', id: phone?.id ?? null, name: phone?.name ?? null }),
  reach: (reach: HomeStatus['reach']) => tell({ do: 'reach', reach }),
  call: (name: string) => tell({ do: 'call', name }),
  /** On mute it greets nobody, except after an outing. */
  mute: (on: boolean) => tell({ do: 'mute', on }),
  stayAwake: (on: boolean) => tell({ do: 'stayAwake', on }),
  /** What to ask when they come back, or null when they are back. */
  outing: (question: string | null) => tell({ do: 'outing', question }),
  /** What was just said to somebody who came home. Only once. */
  greeting: () => tell<{ text: string | null }>({ do: 'greeting' }),
  sample: () => tell({ do: 'sample' }),
};

/** One view, and where its window should go. */
export interface WindowWish extends Where {
  path: string;
  /** This window moves there, instead of a new one. */
  isMain: boolean;
}

/** A window that shows one view, next to the one of Atlas. */
export const isSideWindow = !!(window as { atlasSideWindow?: boolean }).atlasSideWindow;
export const hasCalendar = (): boolean => !isSideWindow && !!wayTo('atlasCalendar');
const note = <T>(body: object): Promise<T> => wayTo('atlasCalendar')?.postMessage(body) as Promise<T>;

/** The Calendar app of this Mac. */
export const calendarApp = {
  /** Asks nobody. Without permission it is empty. */
  read: (days: number) => note<{ events: { title: string; day: string; start: number | null }[] }>({ do: 'read', days }),
  /** macOS asks for permission the first time. Goes into a calendar called Atlas. */
  add: (events: { title: string; day: string; start: number | null; minutes: number | null; place: string | null }[]) => note<{ ids: string[]; problem: string | null }>({ do: 'add', events }),
  remove: (ids: string[]) => note({ do: 'remove', ids }),
};

export const hasDesk = (): boolean => !isSideWindow && !!wayTo('atlasDesk');
const atDesk = <T>(body: object): Promise<T> => wayTo('atlasDesk')?.postMessage(body) as Promise<T>;

/** Timers that ring out loud, and how loud this Mac is. */
export const deskApp = {
  alarms: () => atDesk<{ alarms: { id: number; at: number; text: string }[] }>({ do: 'alarms' }).then(({ alarms }) => alarms),
  /** Says the words at that time, also when the window is closed. Null when it cannot. */
  alarm: (text: string, at: Date) => atDesk<{ id: number | null }>({ do: 'alarm', text: text.slice(0, 200), at: at.getTime() }).then(({ id }) => id),
  /** Null removes all of them. */
  noAlarm: (id: number | null) => atDesk({ do: 'noAlarm', id }),
  /** When to send the wish "orders". Null for never. */
  nextOrder: (at: number | null) => atDesk({ do: 'nextOrder', at }),
  /** Shows the sentences beside other apps, and says them when `aloud`. Behind a locked screen it waits. */
  tell: (lines: string[], aloud: boolean) => atDesk({ do: 'tell', lines: lines.slice(0, 40), aloud }),
  /** In percent. Null for a loudspeaker with a knob of its own. */
  volume: () => atDesk<{ level: number | null }>({ do: 'volume' }).then(({ level }) => level),
  setVolume: (to: number) => atDesk<{ level: number | null }>({ do: 'setVolume', to }).then(({ level }) => level),
  mute: (on: boolean) => atDesk<{ done: boolean }>({ do: 'mute', on }).then(({ done }) => done),
};

/** When the little figure is on the screen. */
export type BuddyMode = 'always' | 'talk' | 'never';
/** What the figure asks of the page: words somebody said or typed next to it, or a click. */
export interface BuddyWish {
  do: 'call' | 'say' | 'listen' | 'quiet' | 'stop' | 'undo' | 'window' | 'close' | 'orders';
  words?: string;
}
export const hasBuddy = (): boolean => !isSideWindow && !!wayTo('atlasBuddy');
const nudge = (body: object): Promise<{ mode: BuddyMode }> => wayTo('atlasBuddy')?.postMessage(body) as Promise<{ mode: BuddyMode }>;

/** The little figure at the edge of the screen. It shows the conversation of this page beside other apps. */
export const buddyApp = {
  /** This page hears wishes from now on. */
  ready: () => nudge({ do: 'ready' }),
  status: () => nudge({ do: 'status' }),
  mode: (mode: BuddyMode) => nudge({ do: 'mode', mode }),
  show: (talk: { you: string; atlas: string; step: string; problem: string; busy: boolean; on: boolean; undo: boolean }) => nudge({ do: 'show', ...talk }),
  /** Without `now` the last words stay for a moment. */
  close: (now: boolean) => nudge({ do: 'close', now }),
  /** Brings the window of this page in front of the other apps. */
  window: () => nudge({ do: 'window' }),
};

export const hasWindows = (): boolean => !isSideWindow && !!wayTo('atlasWindows');
const ask = <T>(body: object): Promise<T> => wayTo('atlasWindows')?.postMessage(body) as Promise<T>;

export const windowsApp = {
  /** Says whether a screen was named that is not there. */
  open: (windows: WindowWish[]) => ask<{ isMissing: boolean }>({ do: 'open', workspace: WORKSPACE, windows }),
  /** Brings back the windows that were open the last time. */
  restore: () => ask({ do: 'restore', workspace: WORKSPACE }),
  apps: () => ask<{ apps: string[] }>({ do: 'apps' }).then(({ apps }) => apps),
  /** The name of the app that opened, or null. */
  launch: (name: string) => ask<{ name: string | null }>({ do: 'launch', name }).then((answer) => answer.name),
  /** A website from the list of the app, by its name. With words, what it finds for them. */
  visit: (name: string, words?: string) => ask<{ name: string | null }>({ do: 'visit', name, ...(words && { words }) }).then((answer) => answer.name),
  /** Opens a window of another Chrome profile. */
  chrome: (folder: string) => ask<{ name: string | null }>({ do: 'chrome', folder }).then((answer) => answer.name !== null),
  /** Talking happens in the first window. */
  talk: () => ask({ do: 'talk' }),
};
