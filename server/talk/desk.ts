import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { toDay } from '../../shared/dates.ts';
import { findClaude, NOT_FOUND, startTalk, type TalkProcess } from '../claude.ts';
import type { Core } from '../context.ts';
import { PROJECT } from '../project.ts';
import { ClaudeStream, LIMIT_REACHED } from '../runs/stream.ts';
import { describeWorld, fittingNotes, whatChanged } from './context.ts';
import { countUsage } from './usage.ts';
import { talkRules, turnPrompt, type Exchange } from './prompt.ts';

export interface TalkLimits {
  /** After so long without a word, Claude Code ends. The conversation is still known. */
  quiet: number;
  /** So long may the first word take. */
  patience: number;
  /** In US dollars for one process. A new one takes over before that is reached. */
  budget: number;
}

const LIMITS: TalkLimits = { quiet: 3 * 60_000, patience: 45_000, budget: 0.25 };
/** So many exchanges are told to a new process. */
const REMEMBERED = 12;

const SLOW = 'Claude did not answer in time. Try again.';
const LIMIT = 'Claude has reached its usage limit. Until it resets, clear commands still work, such as "What\'s next?"';
const STOPPED = 'Claude Code stopped before it could answer. Try again.';

export interface Turn {
  said: string;
  /** What the app did with the last answer. */
  done: string;
}

/** One running Claude Code, for one conversation. */
interface Line {
  process: TalkProcess;
  stream: ClaudeStream;
  /** What it was told about the workspace. */
  world: string | null;
  /** The day it was told, and the excerpts of notes it has read. */
  day: string;
  read: Set<string>;
  onText: (text: string) => void;
  onEnd: () => void;
}

/**
 * The conversation of the open workspace. One Claude Code stays open for it, because starting one takes longer than an
 * answer. It has no tools: all that comes back is text, and nothing here saves anything.
 */
export class TalkDesk {
  readonly #core: Core;
  readonly #limits: TalkLimits;
  #line: Promise<Line> | null = null;
  #past: Exchange[] = [];
  #turn: Promise<unknown> = Promise.resolve();
  #timer: NodeJS.Timeout | undefined;
  #closed = false;
  readonly #folders = new Set<Promise<unknown>>();

  constructor(core: Core, limits: Partial<TalkLimits> = {}) {
    this.#core = core;
    this.#limits = { ...LIMITS, ...limits };
  }

  /** Whether Claude Code runs right now. */
  get running(): boolean {
    return this.#line !== null;
  }

  /** Starts Claude Code ahead of the first word, because somebody is about to talk. */
  async ready(): Promise<void> {
    await this.#open().catch(() => {});
    this.#rest();
  }

  /** Answers one turn. `onText` gets the words while they are written. Returns what went wrong in plain words, or null. */
  say(turn: Turn, onText: (text: string) => void, signal: AbortSignal): Promise<string | null> {
    const work = this.#turn.then(() => this.#say(turn, onText, signal));
    this.#turn = work.catch(() => {});
    return work;
  }

  /** The conversation is over and forgotten. */
  async end(): Promise<void> {
    this.#past = [];
    await this.#hangUp();
  }

  async close(): Promise<void> {
    this.#closed = true;
    await this.end();
    await Promise.all(this.#folders);
  }

  async #say({ said, done }: Turn, onText: (text: string) => void, signal: AbortSignal): Promise<string | null> {
    clearTimeout(this.#timer);
    if (signal.aborted || this.#closed) return null;
    let line: Line;
    try {
      line = await this.#open();
    } catch (error) {
      return error instanceof Error && error.message === NOT_FOUND ? NOT_FOUND : STOPPED;
    }
    const now = new Date();
    const world = describeWorld(this.#core, now);
    const day = toDay(now);
    const notes = fittingNotes(this.#core, said).filter(({ path, text }) => !line.read.has(`${path}\n${text}`));
    for (const { path, text } of notes) line.read.add(`${path}\n${text}`);
    const isNew = line.world === null || line.day !== day;
    const prompt = turnPrompt({ said, done, now, world: isNew ? world : null, changes: isNew ? null : whatChanged(line.world!, world), notes, before: line.world === null ? this.#past : [] });
    [line.world, line.day] = [world, day];
    line.stream.problem = null;

    let answer = '';
    const problem = await new Promise<string | null>((resolve) => {
      const patience = setTimeout(() => finish(SLOW), this.#limits.patience);
      let over = false;
      const finish = (problem: string | null): void => {
        if (over) return;
        over = true;
        clearTimeout(patience);
        signal.removeEventListener('abort', stop);
        [line.onText, line.onEnd] = [() => {}, () => {}];
        // It may still be writing, or it is broken. The next turn gets a new one.
        if (problem) void this.#hangUp();
        resolve(problem);
      };
      const stop = (): void => {
        line.process.interrupt();
        line.onText = () => {};
        line.onEnd = () => finish(null);
        clearTimeout(patience);
        setTimeout(() => {
          line.process.stop();
          finish(null);
        }, 2000).unref();
      };
      line.onText = (text) => {
        clearTimeout(patience);
        answer += text;
        onText(text);
      };
      // With words already said, a problem at the end is nothing to talk about.
      line.onEnd = () => finish(answer ? null : line.stream.problem);
      signal.addEventListener('abort', stop, { once: true });
      line.process.say(prompt);
      void line.process.ended.then(({ code, errors }) => finish(answer || signal.aborted ? null : line.stream.problem ?? (errors ? line.stream.explain(code, errors) : STOPPED)));
    });
    void countUsage('talk', line.stream.takeTokens());
    if (!problem) this.#past = [...this.#past, { said, answer }].slice(-REMEMBERED);
    if ((line.stream.costUsd ?? 0) > this.#limits.budget * 0.8) await this.#hangUp();
    this.#rest();
    return problem === LIMIT_REACHED ? LIMIT : problem;
  }

  /** Claude Code ends by itself when nobody says anything. */
  #rest(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#hangUp(), this.#limits.quiet);
    this.#timer.unref();
  }

  #open(): Promise<Line> {
    if (this.#line) return this.#line;
    const line = this.#start();
    this.#line = line;
    line.then(
      ({ process }) => process.ended.then(() => this.#forget(line)),
      () => this.#forget(line),
    );
    return line;
  }

  #forget(line: Promise<Line>): void {
    if (this.#line === line) this.#line = null;
  }

  async #hangUp(): Promise<void> {
    clearTimeout(this.#timer);
    const line = this.#line;
    this.#line = null;
    const open = await line?.catch(() => null);
    if (!open) return;
    open.process.stop();
    await open.process.ended;
  }

  async #start(): Promise<Line> {
    const { info, settings } = this.#core;
    const file = await findClaude();
    if (!file) throw new Error(NOT_FOUND);
    const rules = talkRules(await fs.readFile(nodePath.join(PROJECT, 'templates/talk/rules.md'), 'utf8'), info.kind);
    // Nothing lies here, so there is nothing to find.
    const cwd = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-talk-'));
    const remove = (): Promise<void> => fs.rm(cwd, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    if (this.#closed) {
      await remove();
      throw new Error('closed');
    }
    const line = { world: null, day: '', read: new Set(), onText: () => {}, onEnd: () => {} } as unknown as Line;
    line.stream = new ClaudeStream({ vault: cwd, skill: null, tools: [], onStep: () => {}, onText: (text) => line.onText(text), onEnd: () => line.onEnd() });
    line.process = startTalk(file, { rules, cwd, model: settings.value.talk.model, budget: this.#limits.budget }, (text) => {
      if (!line.stream.read(text)) line.process.stop();
    });
    const gone = line.process.ended.then(remove).finally(() => this.#folders.delete(gone));
    this.#folders.add(gone);
    return line;
  }
}
