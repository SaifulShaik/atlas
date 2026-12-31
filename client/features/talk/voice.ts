import { create } from 'zustand';
import { messageOf } from '../../lib/api.ts';
import { hasVoice, onVoiceNews, voiceApp, type VoiceNews } from '../../lib/macApp.ts';
import { load, store } from '../../lib/storage.ts';
import { endDay, reached } from '../../store/day.ts';
import { setTalkLevel, setTalkState } from '../../store/talk.ts';
import { known } from './commands.ts';
import { interrupt, mouth, say, tell } from './talk.ts';

interface Voice {
  /** The microphone is open, or about to be. */
  isOn: boolean;
  /** What somebody is saying right now. */
  words: string;
  /** Something is in the way. `fix` is what a click can do about it. */
  problem: { text: string; fix: 'download' | null } | null;
  isLoading: boolean;
}
const NOTHING: Voice = { isOn: false, words: '', problem: null, isLoading: false };
export const useVoice = create<Voice>()(() => NOTHING);

const USED = 'talk-out-loud';
/** Whoever talked last time wants to talk again. It is only asked after somebody opened the conversation. */
export const likesVoice = (): boolean => hasVoice() && load(USED, false);

const LACKS = {
  old: 'Talking out loud needs macOS 26 or newer. Typing works.',
  language: 'macOS cannot turn this language into words by itself yet. Typing works.',
};
const DENIED = 'macOS does not let Atlas use the microphone. You can change that in System Settings, under Privacy & Security, Microphone.';

const silent = { ...mouth };
let leave: (() => void) | null = null;

const fail = (text: string, fix: 'download' | null = null): void => useVoice.setState({ ...NOTHING, problem: { text, fix } });

function hear(news: VoiceNews): void {
  if (news.kind === 'state') {
    setTalkState(news.state === 'starting' ? 'resting' : news.state);
    if (news.state === 'listening') endDay();
  } else if (news.kind === 'saying') reached(news.text);
  else if (news.kind === 'level') setTalkLevel(news.level);
  else if (news.kind === 'words') useVoice.setState({ words: news.text });
  else if (news.kind === 'timer') tell(news.text);
  else if (news.kind === 'cut') interrupt();
  else if (news.kind === 'turn') {
    useVoice.setState({ words: '' });
    void say(news.text);
  } else if (news.kind === 'problem') fail(news.text);
  else if (news.kind === 'ended') letGo();
}

/** Back to words on the screen only. */
function letGo(): void {
  if (mouth.isLoud) endDay();
  leave?.();
  leave = null;
  Object.assign(mouth, silent);
  setTalkState('resting');
  useVoice.setState(({ problem }) => ({ ...NOTHING, problem }));
}

/** Names that are hard to hear. They stay on this Mac. */
function hints(): string[] {
  const { areas, steps } = known();
  return [...new Set(['Atlas', ...steps.map(({ name }) => name), ...areas.map(({ name }) => name)])].filter((name) => name.length <= 60).slice(0, 100);
}

/** Opens the microphone. Call it only after a click or a key. The first time, macOS asks. */
export function startVoice(): Promise<void> {
  if (!hasVoice()) return Promise.resolve();
  // Whoever comes second waits for the same microphone. Words that are said before it is open are lost.
  if (!useVoice.getState().isOn) opening = open(++round);
  return opening;
}
let opening: Promise<void> = Promise.resolve();
/** Goes up with every start and stop, so that an old start does not go on. */
let round = 0;

async function open(mine: number): Promise<void> {
  useVoice.setState({ ...NOTHING, isOn: true });
  leave = onVoiceNews(hear);
  Object.assign(mouth, {
    say: (text: string) => void voiceApp.say(text.slice(0, 1000)),
    hush: () => void voiceApp.hush(),
    rest: () => void voiceApp.rest(),
    isLoud: true,
  });
  try {
    let status = await voiceApp.status();
    if (mine !== round) return;
    if (status.lack === 'model') {
      letGo();
      return fail(`Your Mac needs Apple's speech model${status.language ? ` for ${status.language}` : ''} first. Apple provides it for free, and it stays on your Mac.`, 'download');
    }
    if (status.lack) {
      letGo();
      return fail(LACKS[status.lack]);
    }
    if (status.mic === 'unasked') status = await voiceApp.allow();
    if (mine !== round) return;
    if (status.mic !== 'yes') {
      letGo();
      return fail(DENIED);
    }
    const { problem } = await voiceApp.begin(hints());
    if (mine !== round) return;
    if (problem) {
      letGo();
      return fail(problem);
    }
    store(USED, true);
  } catch (error) {
    if (mine !== round) return;
    letGo();
    fail(messageOf(error));
  }
}

/** Closes the microphone. `isChoice` is somebody who would rather type. */
export function stopVoice(isChoice = false): void {
  if (isChoice) store(USED, false);
  if (!useVoice.getState().isOn) return;
  round++;
  void voiceApp.end();
  letGo();
}

export async function loadModel(): Promise<void> {
  useVoice.setState({ isLoading: true });
  const { problem } = await voiceApp.download().catch((error: unknown) => ({ problem: messageOf(error) }));
  if (problem) return fail(`The speech model could not be loaded. ${problem}`, 'download');
  useVoice.setState(NOTHING);
}
