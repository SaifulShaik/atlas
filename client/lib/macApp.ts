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
}
export interface Voices {
  voices: { id: string; name: string; isGood: boolean }[];
  voice: string | null;
}
/** What the app tells the page while somebody talks. */
export type VoiceNews =
  | { kind: 'state'; state: 'resting' | 'starting' | 'listening' | 'thinking' | 'speaking' }
  | { kind: 'words' | 'turn' | 'problem'; text: string }
  | { kind: 'level'; level: number }
  | { kind: 'cut' }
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
  choose: (voice: string) => order({ do: 'choose', voice }),
  wake: (on: boolean) => order<{ problem: string | null }>({ do: 'wake', on }),
  onlyPlugged: (on: boolean) => order({ do: 'onlyPlugged', on }),
  sample: () => order({ do: 'sample' }),
};

export function onVoiceNews(hear: (news: VoiceNews) => void): () => void {
  const listen = (event: Event): void => hear((event as CustomEvent<VoiceNews>).detail);
  addEventListener('atlas:voice', listen);
  return () => removeEventListener('atlas:voice', listen);
}

/** One view, and where its window should go. */
export interface WindowWish extends Where {
  path: string;
  /** This window moves there, instead of a new one. */
  isMain: boolean;
}

/** A window that shows one view, next to the one of Atlas. */
export const isSideWindow = !!(window as { atlasSideWindow?: boolean }).atlasSideWindow;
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
  /** Talking happens in the first window. */
  talk: () => ask({ do: 'talk' }),
};
