import type { Tokens } from '../../shared/talk/usage.ts';
import nodePath from 'node:path';
import { titleOf } from '../../shared/paths.ts';
import { SIGNED_OUT, TOO_OLD, TOOLS } from '../claude.ts';

type Loose = Record<string, unknown>;
const object = (value: unknown): Loose => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Loose) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export const LIMIT_REACHED = 'Claude has reached its usage limit. Nothing was changed. Start the run again when the limit has reset.';
export const NO_NETWORK = 'Claude could not be reached. Check your internet connection and try again.';
export const UNREADABLE = 'Claude did not send a draft that Atlas can read. Try again, or say more exactly what you want.';
export const WRITING = 'Writing the draft';
const REFUSED = 'Asked for a file it may not read. Refused';

/** What Claude sends back, before Atlas has checked it. */
export interface Answer {
  title: string;
  summary: string;
  content: string;
}

const MAX_STEP = 90;
const short = (words: string): string => (words.length > MAX_STEP ? `${words.slice(0, MAX_STEP - 1).trimEnd()}…` : words);

/** "churn|cancel(led)?" becomes "churn or cancelled". Empty when a pattern cannot be read out loud. */
function plainPattern(pattern: string): string {
  const words = pattern
    .replace(/\(\?i\)|\\b|[()?^$]/g, '')
    .replace(/\.\*|\\s[+*]?/g, ' ')
    .split('|')
    .map((word) => word.trim())
    .filter(Boolean);
  if (words.some((word) => /[\\[\]{}+*]/.test(word))) return '';
  return words.slice(0, 3).join(' or ');
}

/** One use of a tool as a short sentence, or null when there is nothing to tell. */
export function describeTool(name: string, input: Loose, vault: string, skill: string | null): string | null {
  const home = skill === null ? null : nodePath.resolve(skill);
  const place = (path: string): { path: string; own: boolean } => {
    const full = nodePath.resolve(vault, path);
    return home !== null && full.startsWith(home + nodePath.sep) ? { path: nodePath.relative(home, full), own: false } : { path: nodePath.relative(vault, full), own: true };
  };
  if (name === 'Read') {
    const { path, own } = place(text(input.file_path));
    if (own && /^\.\.(?:$|[/\\])|^\.(?:atlas|git)[/\\]|(?:^|[/\\])\.env/.test(path)) return REFUSED;
    const title = titleOf(path.replaceAll(nodePath.sep, '/'));
    return title ? short(own ? `Reading ${title}` : `Reading ${title} from the skill`) : null;
  }
  if (name === 'Grep') {
    const words = plainPattern(text(input.pattern));
    return short(words ? `Searching for ${words}` : 'Searching the notes');
  }
  if (name === 'Glob') {
    const folder = /^((?:[^*?{}[\]]+\/)+)/.exec(place(nodePath.join(text(input.path) || vault, text(input.pattern))).path.replaceAll(nodePath.sep, '/'))?.[1];
    return short(folder ? `Looking through ${folder.replace(/\/$/, '')}` : 'Looking through the notes');
  }
  return name === 'StructuredOutput' ? WRITING : null;
}

/** Reads what Claude Code prints, line by line, and keeps what Atlas needs to know. */
export class ClaudeStream {
  /** The answer in the shape that was asked for. Nobody has checked its values yet. */
  output: Loose | null = null;
  costUsd: number | null = null;
  /** Answers that are complete, and those that were cut off before Claude Code summed them up. */
  #tokens: Tokens = NONE;
  #open = new Map<string, Tokens>();
  /** Every tool Claude Code offered at the start. Null as long as it has not begun. */
  offered: string[] | null = null;
  /** The state of each connector by its name, such as "connected". */
  connectors = new Map<string, string>();
  /** Reason why there will be no draft, in plain words. */
  problem: string | null = null;
  readonly #tell: (step: string) => void;
  readonly #write: (text: string) => void;
  readonly #done: () => void;
  readonly #vault: string;
  readonly #skill: string | null;
  readonly #tools: readonly string[];
  #finished = false;
  #refused = 0;

  /** `onText` gets every piece of plain text as it is written, and `onEnd` hears when an answer is complete. */
  constructor({ vault, skill, tools = TOOLS, onStep, onText = () => {}, onEnd = () => {} }: { vault: string; skill: string | null; tools?: readonly string[]; onStep: (step: string) => void; onText?: (text: string) => void; onEnd?: () => void }) {
    this.#vault = vault;
    this.#skill = skill;
    this.#tools = tools;
    this.#tell = onStep;
    this.#write = onText;
    this.#done = onEnd;
  }

  /** Gives the tokens since it was last asked. */
  takeTokens(): Tokens {
    const all = [...this.#open.values()].reduce(add, this.#tokens);
    this.#tokens = NONE;
    this.#open.clear();
    return all;
  }

  /** The draft of a skill, or null when there is none. */
  get answer(): Answer | null {
    const { title, summary, content } = this.output ?? {};
    return typeof content === 'string' && content.trim() ? { title: text(title), summary: text(summary), content } : null;
  }

  /** Returns false when waiting any longer is pointless. */
  read(line: string): boolean {
    let event: Loose;
    try {
      event = object(JSON.parse(line));
    } catch {
      // Not every line is meant for us. A broken last line shows up as a missing answer.
      return true;
    }
    if (event.type === 'system') return this.#system(event);
    if (event.type === 'assistant') this.#assistant(event);
    else if (event.type === 'stream_event') this.#partial(object(event.event));
    else if (event.type === 'result') this.#result(event);
    return true;
  }

  /** What went wrong, once the process has ended without an answer. */
  explain(code: number | null, errors: string): string {
    if (this.problem) return this.problem;
    if (/unknown option/i.test(errors)) return TOO_OLD;
    if (/ENOENT|EACCES/.test(errors) && code === null) return 'Claude Code could not be started. Check that the claude command works in a terminal.';
    return this.#finished || code === 0 ? UNREADABLE : 'Claude Code stopped before it was done. Try again.';
  }

  #system(event: Loose): boolean {
    if (event.subtype === 'init') {
      this.offered = list(event.tools).map(text);
      this.connectors = new Map(list(event.mcp_servers).map(object).map(({ name, status }) => [text(name), text(status)]));
      const extra = list(event.tools).filter((tool) => !this.#tools.includes(text(tool)) && tool !== 'StructuredOutput');
      if (!extra.length) return true;
      this.problem = 'Claude Code offered more tools than Atlas allows, so Atlas stopped it before it began.';
      return false;
    }
    if (event.subtype !== 'api_retry') return true;
    // Claude Code tries ten times. A wrong key does not get better by waiting.
    if (event.error === 'authentication_failed' && ++this.#refused >= 2) {
      this.problem = SIGNED_OUT;
      return false;
    }
    this.#tell(event.error_status === null || event.error === 'unknown' ? 'No connection. Trying again' : 'Claude is busy. Trying again');
    return true;
  }

  #assistant(event: Loose): void {
    const { id, usage } = object(event.message);
    // One message comes in several pieces with the same number.
    if (usage) this.#open.set(text(id), tokensOf(usage));
    for (const block of list(object(event.message).content).map(object)) {
      if (block.type !== 'tool_use') continue;
      const step = describeTool(text(block.name), object(block.input), this.#vault, this.#skill);
      if (step) this.#tell(step);
    }
  }

  /** The draft is one long tool call, so its beginning is worth a step of its own. */
  #partial(event: Loose): void {
    const { type, text: words } = object(event.delta);
    if (event.type === 'content_block_delta' && type === 'text_delta') this.#write(text(words));
    const block = object(event.content_block);
    if (event.type === 'content_block_start' && block.type === 'tool_use' && block.name === 'StructuredOutput') this.#tell(WRITING);
  }

  #result(event: Loose): void {
    this.#finished = true;
    if (event.usage) {
      this.#open.clear();
      this.#tokens = add(this.#tokens, tokensOf(event.usage));
    }
    if (typeof event.total_cost_usd === 'number') this.costUsd = event.total_cost_usd;
    const output = object(event.structured_output);
    if (Object.keys(output).length) this.output = output;
    else if (event.is_error === true || event.subtype !== 'success') this.problem = resultProblem(event);
    this.#done();
  }
}

const NONE: Tokens = { fresh: 0, again: 0, wrote: 0 };
const add = (a: Tokens, b: Tokens): Tokens => ({ fresh: a.fresh + b.fresh, again: a.again + b.again, wrote: a.wrote + b.wrote });
const tokensOf = (value: unknown): Tokens => {
  const from = object(value);
  const of = (key: string): number => Number(from[key]) || 0;
  return { fresh: of('input_tokens') + of('cache_creation_input_tokens'), again: of('cache_read_input_tokens'), wrote: of('output_tokens') };
};

/** Turns the failures of Claude Code into sentences that say what to do. */
function resultProblem(event: Loose): string {
  const said = [text(event.result), ...list(event.errors).map(text)].join(' ').trim();
  const status = Number(event.api_error_status);
  if (event.subtype === 'error_max_budget_usd') return 'This run reached its spending limit, so Atlas stopped it. Try again with a smaller task or a shorter note.';
  if (/not logged in|\/login|api key|authenticat|oauth/i.test(said) || status === 401) return SIGNED_OUT;
  if (/credit balance|billing/i.test(said)) return 'There is no credit left on the Claude account. Add some, or sign in with a plan. Then try again.';
  if (status === 429 || /(?:usage|session|weekly|rate) limit|limit reached/i.test(said)) return LIMIT_REACHED;
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|can.t reach|unable to connect|connection error/i.test(said)) return NO_NETWORK;
  if (/prompt is too long|too many tokens|context window/i.test(said) || status === 413) return 'The skill and the note are too long for Claude together. Choose a shorter note.';
  if (status === 404 || /selected model|model .*not (?:exist|available|found)/i.test(said)) return 'Claude does not know the model that is set for skills, or your plan does not include it. Choose another one in Settings.';
  if (status >= 500 || /overloaded/i.test(said)) return 'Claude is very busy right now. Try again in a few minutes.';
  return 'Claude Code stopped before it was done. Try again.';
}
