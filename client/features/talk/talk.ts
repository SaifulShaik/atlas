import { create } from 'zustand';
import type { CheckIn } from '../../../shared/talk/checkin.ts';
import { isForCoach } from '../../../shared/talk/coach.ts';
import type { Line } from '../../../shared/talk/briefing.ts';
import { understand } from '../../../shared/talk/fast.ts';
import { readItem } from '../../../shared/talk/items.ts';
import { readGoodbye } from '../../../shared/talk/mute.ts';
import { Reply } from '../../../shared/talk/reply.ts';
import { readResearch } from '../../../shared/talk/research.ts';
import { wordsIn } from '../../../shared/talk/words.ts';
import { api, messageOf, talk } from '../../lib/api.ts';
import { keepPageWhile } from '../../lib/letGo.ts';
import { endDay, goThrough } from '../../store/day.ts';
import { setLanded, setTalkState } from '../../store/talk.ts';
import type { Undo } from '../../store/tidy.ts';
import { carryOut, known, savedOf, sayOutcomes, type Place } from './commands.ts';
import { findApps } from './windows.ts';
import { forJob, macCalendar, startJob, type Heard, type How } from './job.ts';
import { setMuted } from './mute.ts';
import { groundFor, keepWords, save, undoOf, type Outcome, type Saved } from './save.ts';

export interface Entry {
  id: number;
  who: 'you' | 'atlas';
  text: string;
  saved: Saved[];
  links: Place[];
  /** The day, sentence by sentence. */
  lines?: Line[];
  /** Something went wrong, and the text says what. */
  isProblem?: boolean;
  /** Its things were taken back. */
  undone?: boolean;
}

interface Talk {
  entries: Entry[];
  /** An answer is on its way. */
  busy: boolean;
}

export const useTalk = create<Talk>()(() => ({ entries: [], busy: false }));

/** What was asked last, and what came of it. */
export const latest = (entries: Entry[]): Entry[] => entries.slice(Math.max(0, entries.findLastIndex(({ who }) => who === 'you')));

/** What a voice does with an answer. Without one, the words on the screen are all, and then it rests. */
export interface Mouth {
  say: (sentence: string) => void;
  hush: () => void;
  /** The answer is complete. */
  rest: () => void;
  /** It says things out loud, and tells when each sentence begins. */
  isLoud?: boolean;
}
export const mouth: Mouth = { isLoud: false, say: () => {}, hush: () => {}, rest: () => setTalkState('resting') };
/** Told when somebody is done, such as with "that's all". */
export const onStop = new Set<() => void>();

let nextId = 1;
/** What was saved, answer by answer, so that "undo that" knows what to take back. */
let saves: { entry: number; undo: Undo }[] = [];
/** What the person said in this conversation, and what happened since Claude last heard of it. */
let before = '';
let news: string[] = [];
/** Claude has heard in this conversation what is in the calendar of the Mac. */
let knowsMac = false;
let answering: AbortController | null = null;
/** Takes the next answers instead of Claude, such as during a check-in. */
let script: ((said: string) => Promise<void>) | null = null;
export const follow = (next: typeof script): void => void (script = next);
/** Begins a check-in. Set by checkin.ts. */
export const checkIn: { start: (when: CheckIn | null) => void } = { start: () => {} };
/** One turn after the other. */
let turn: Promise<unknown> = Promise.resolve();
/** Goes up when the conversation ends, so that a late answer does not begin a new one. */
let round = 0;
/** Gives a way to ask later whether it is still the same conversation. */
export const isSame = (): (() => boolean) => {
  const now = round;
  return () => now === round;
};

function add(entry: Pick<Entry, 'who' | 'text'> & Partial<Entry>): number {
  const id = nextId++;
  useTalk.setState(({ entries }) => ({ entries: [...entries.slice(-80), { id, saved: [], links: [], ...entry }] }));
  return id;
}
const change = (id: number, next: (entry: Entry) => Partial<Entry>): void =>
  useTalk.setState(({ entries }) => ({ entries: entries.map((entry) => (entry.id === id ? { ...entry, ...next(entry) } : entry)) }));

const join = (...parts: string[]): string => parts.filter(Boolean).join(' ');

/** Remembers how to take the things of an answer back. */
function remember(entry: number, saved: Saved[]): void {
  if (saved.length) saves = [...saves.filter((one) => one.entry !== entry).slice(-30), { entry, undo: undoOf(saved) }];
}

/** Lets the brain show where new things are. */
const show = (saved: Saved[]): void => {
  const paths = saved.flatMap(({ path }) => path ?? []);
  if (paths.length) setLanded(paths);
};

/** Shows an answer that is complete, and says it. */
export function tell(text: string, more: Partial<Entry> = {}): void {
  const id = add({ who: 'atlas', text, ...more });
  remember(id, more.saved ?? []);
  show(more.saved ?? []);
  if (!more.lines) return void (text && mouth.say(text));
  goThrough(more.lines, !!mouth.isLoud);
  for (const line of more.lines) mouth.say(line.text);
}

/** Quiet until somebody says "Hey Atlas". What it was told to do goes on. */
function goMute(isLeaving: boolean): void {
  setMuted(true, isLeaving);
  for (const stop of onStop) stop();
}

const heard: Heard = { tell, note: (text) => void news.push(text) };

/** The Mac has said this already, to somebody who came home. */
export function wasGreeted(text: string): void {
  add({ who: 'atlas', text });
  news.push(`They just came home, and the app asked: ${text}`);
}

/** Takes back everything that one answer has saved. Without an entry it is the last one. */
export async function undo(entry = saves.at(-1)?.entry): Promise<void> {
  const last = saves.find((one) => one.entry === entry);
  if (!last) return tell('There is nothing to take back.');
  saves = saves.filter((one) => one !== last);
  try {
    await last.undo();
    change(last.entry, () => ({ undone: true }));
    news.push('The person took back what was saved last.');
    tell('Taken back.');
  } catch (error) {
    // Part of it may be gone already, and nobody should believe that all of it is.
    tell(`Not everything could be taken back. ${messageOf(error)}`, { isProblem: true });
  }
}

/** Ends the answer that is on its way. */
export function interrupt(): void {
  answering?.abort();
  endDay();
  mouth.hush();
}

/** The one way in for everything somebody says or types. */
export function say(words: string): Promise<void> {
  const said = words.replace(/\s+/g, ' ').trim();
  if (!said) return Promise.resolve();
  // Talking on means that the last answer was heard.
  interrupt();
  const now = round;
  const work = turn.then(() => (now === round ? answer(said) : undefined));
  turn = work.catch(() => {});
  return work;
}

async function answer(words: string): Promise<void> {
  add({ who: 'you', text: words });
  const { isGoodbye, isLeaving, rest: said } = readGoodbye(words);
  if (isGoodbye && !said) return goMute(isLeaving);
  useTalk.setState({ busy: true });
  setTalkState('thinking');
  try {
    if (!script && forJob(said, heard)) return isGoodbye ? goMute(isLeaving) : undefined;
    await findApps();
    const commands = understand(said, known());
    // In a check-in every word is an answer, except for the two that always work.
    if (script && !commands?.every((command) => command.do === 'stop' || command.do === 'undo')) return await script(said);
    if (!commands && isForCoach(said)) {
      await keepWords(said).catch(() => {});
      const earlier = before;
      before = `${before}\n${said}`.slice(-6000);
      return void startJob(said, earlier, heard, { on: 'coach', hard: true });
    }
    if (!commands && readResearch(said)) {
      await keepWords(said).catch(() => {});
      before = `${before}\n${said}`.slice(-6000);
      return void startJob(said, '', heard, { on: 'research', hard: true });
    }
    if (!commands) return void (await ask(said));
    const asked = commands.find((command) => command.do === 'checkIn');
    if (asked) return checkIn.start(asked.when);
    const rest = commands.filter((command) => command.do !== 'stop' && command.do !== 'undo');
    if (commands.some((command) => command.do === 'undo')) await undo();
    if (rest.length) {
      const told = await carryOut(rest);
      void api.countFree().catch(() => {});
      tell(told.text, told);
      news.push(`They said "${said}" and the app did it: ${told.text}`);
      before += `\n${said}`;
    }
    if (commands.some((command) => command.do === 'stop')) for (const stop of onStop) stop();
  } catch (error) {
    tell(messageOf(error), { isProblem: true });
    if (isGoodbye) goMute(isLeaving);
  } finally {
    useTalk.setState({ busy: false });
    mouth.rest();
  }
}

/** Long enough to be worth keeping, and no question. */
const isTelling = (said: string): boolean => wordsIn(said).length > 12 && !said.endsWith('?');

/**
 * Claude answers. What it proposes is checked and saved here, before the answer is said. Quietly means that somebody
 * else is talking, and only the saving counts. Then the words are kept already.
 */
export async function ask(said: string, quietly = false): Promise<Outcome[]> {
  const id = quietly ? 0 : add({ who: 'atlas', text: '' });
  const ground = groundFor(said, before);
  const earlier = before;
  before = `${before}\n${said}`.slice(-6000);
  const outcomes: Outcome[] = [];
  let job: How | null = null;
  let left = 0;
  let kept: Promise<unknown> | null = null;
  // The words go into the note first. Taking back what was made of them leaves them there.
  const keep = (): Promise<unknown> => (kept ??= quietly ? Promise.resolve() : keepWords(said).catch((error: unknown) => outcomes.push({ failed: `Your words could not be kept. ${messageOf(error)}` })));

  const speak = (text: string): void => {
    if (!text || quietly) return;
    change(id, (entry) => ({ text: join(entry.text, text) }));
    mouth.say(text);
  };
  let work: Promise<unknown> = Promise.resolve();
  let speech: Promise<unknown> = Promise.resolve();
  let [told, toldLeft] = [0, 0];
  /** Says what was saved since the last time, as soon as it is. Never before, and never without. */
  const settle = (): void => {
    const batch = work;
    speech = speech.then(() => batch).then(() => {
      const fresh = outcomes.slice(told);
      const unsorted = left - toldLeft;
      [told, toldLeft] = [outcomes.length, left];
      const text = join(sayOutcomes(fresh), unsorted ? `${unsorted === 1 ? 'One thing' : `${unsorted} things`} I didn't sort, because I wasn't sure. Your words are in today's note.` : '');
      if (!text || quietly) return;
      const saved = savedOf(outcomes);
      change(id, () => ({ saved }));
      remember(id, saved);
      show(savedOf(fresh));
      news.push(text);
      speak(text);
    });
  };
  const reply = new Reply({
    onItem: (value) => {
      // Claude only says that there is something to do. What it is are the words of the person.
      if (!quietly && value && typeof value === 'object' && (value as { do?: unknown }).do === 'job') {
        const { on, hard } = value as { on?: unknown; hard?: unknown };
        return void (job = { on: on === 'mac' || on === 'mail' || on === 'coach' || on === 'research' ? on : 'web', hard: hard === true });
      }
      const item = readItem(value, ground);
      if (!item) left++;
      work = work.then(keep).then(async () => void (item && outcomes.push(await save(item))));
    },
    onSentence: (sentence) => {
      settle();
      speech = speech.then(() => speak(sentence));
    },
  });

  const stop = new AbortController();
  if (!quietly) answering = stop;
  if (!quietly && !knowsMac) {
    knowsMac = true;
    const days = await macCalendar(14);
    if (days) news.push(`In the Calendar app of their Mac, the next 14 days:\n${days}`);
  }
  const done = news.join('\n');
  news = [];
  let problem: string | null = null;
  try {
    await talk({ said, done }, (text) => reply.add(text), stop.signal);
  } catch (error) {
    if (!stop.signal.aborted) problem = messageOf(error);
  }
  if (answering === stop) answering = null;
  // Half a line at the end is no thing to save.
  if (!problem && !stop.signal.aborted) reply.end();
  if (problem || isTelling(said)) work = work.then(keep);
  settle();
  await speech;
  if (quietly) return outcomes;
  if (problem) {
    change(id, () => ({ isProblem: true }));
    speak(`${problem} Your words are in today's note.`);
  }
  if (job && !problem && !stop.signal.aborted) void startJob(said, earlier, heard, job);
  // Nothing to show: it was interrupted before the first word.
  if (!useTalk.getState().entries.find((entry) => entry.id === id)?.text) useTalk.setState(({ entries }) => ({ entries: entries.filter((entry) => entry.id !== id) }));
  return outcomes;
}

/** Somebody is about to talk. Says what stands in the way of Claude, or null. */
export const begin = (): Promise<string | null> => api.talkReady().then(({ problem }) => problem, messageOf);

/** Ends the conversation. What was saved can still be taken back with "undo that" in the next one. */
export function finish(): void {
  round++;
  script = null;
  interrupt();
  before = '';
  news = [];
  knowsMac = false;
  useTalk.setState({ entries: [] });
  setTalkState('resting');
  setLanded([]);
  void api.endTalk().catch(() => {});
}

keepPageWhile(() => useTalk.getState().busy);
