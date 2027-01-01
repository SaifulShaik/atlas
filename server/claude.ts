import { execFile, spawn } from 'node:child_process';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { createInterface } from 'node:readline';
import type { Writable } from 'node:stream';
import type { ClaudeStatus } from '../shared/types.ts';
import { APP_DIR } from './vault.ts';

const WINDOWS = process.platform === 'win32';

export const NOT_FOUND = 'Claude Code was not found on this computer. Atlas needs it to use your skills. Everything else works without it.';
export const SIGNED_OUT = 'Claude Code is not signed in. Open a terminal, type claude and sign in. Then try again.';
export const TOO_OLD = 'This version of Claude Code is too old for Atlas. Open a terminal, run claude update and try again.';

/** Looks for the `claude` command. ATLAS_CLAUDE names another one, for example for tests. */
export async function findClaude(): Promise<string | null> {
  const home = os.homedir();
  // On Windows, npm only puts a .cmd file on the path, and that needs a shell. The program itself lies next to it.
  const names = WINDOWS ? ['claude.exe', 'node_modules/@anthropic-ai/claude-code/bin/claude.exe'] : ['claude'];
  // Relative entries could lead into the vault, and a vault can come from somebody else.
  const path = (process.env.PATH ?? '').split(nodePath.delimiter).filter((dir) => nodePath.isAbsolute(dir));
  const usual = [`${home}/.local/bin`, `${home}/.claude/local`, '/opt/homebrew/bin', '/usr/local/bin', `${home}/.npm-global/bin`, `${home}/.bun/bin`, `${home}/.volta/bin`];
  const files = process.env.ATLAS_CLAUDE ? [process.env.ATLAS_CLAUDE] : [...path, ...usual].flatMap((dir) => names.map((name) => nodePath.join(dir, name)));
  for (const file of files) {
    const works = await fs.access(file, constants.X_OK).then(() => fs.stat(file)).then((stat) => stat.isFile(), () => false);
    if (works) return file;
  }
  return null;
}

/** A script needs Node to run it. Windows cannot start one by itself. */
const launch = (file: string, args: string[]): [string, string[]] => (/\.[cm]?js$/.test(file) ? [process.execPath, [file, ...args]] : [file, args]);

/** Settings of a Claude Code session that say how to sign in or connect. All others would make it think it runs inside another session. */
const SIGN_IN = /^CLAUDE_(?:CONFIG_DIR$|CODE_(?:OAUTH_TOKEN|API_KEY|USE_|SKIP_\w+_AUTH$|CLIENT_|CERT_STORE))/;

export function cleanEnv(from: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(from)) {
    if ((/^(?:CLAUDE|ATLAS_|AI_AGENT$|NODE_OPTIONS$)/.test(name) && !SIGN_IN.test(name)) || value === undefined) continue;
    env[name] = value;
  }
  // Without this, "@Pricing.md" inside a note would make Claude Code load that file as if the founder had asked for it.
  env.CLAUDE_CODE_DISABLE_ATTACHMENTS = '1';
  env.DISABLE_AUTOUPDATER = '1';
  return env;
}

const ask = (file: string, args: string[]): Promise<string> =>
  new Promise((resolve) => {
    execFile(...launch(file, args), { timeout: 8000, env: cleanEnv(process.env), cwd: os.tmpdir() }, (_error, output) => resolve(output));
  });

async function look(): Promise<ClaudeStatus> {
  const file = await findClaude();
  if (!file) return { found: false, version: null, problem: NOT_FOUND };
  const [version, account] = await Promise.all([ask(file, ['--version']), ask(file, ['auth', 'status'])]);
  const number = /\d+\.\d+\.\d+/.exec(version)?.[0] ?? null;
  if (!number) return { found: true, version: null, problem: 'Claude Code is installed but does not start. Open a terminal, type claude and see what it says.' };
  // The answer also holds the name and address of the account. Only this one word is read.
  return { found: true, version: number, problem: /"loggedIn"\s*:\s*false/.test(account) ? SIGNED_OUT : null };
}

const FRESH = 30_000;
let last: { at: number; command: string | undefined; status: ClaudeStatus } | null = null;

/** Problems are looked up again each time, so signing in shows at once. */
export async function claudeStatus(): Promise<ClaudeStatus> {
  const command = process.env.ATLAS_CLAUDE;
  if (last && !last.status.problem && last.command === command && Date.now() - last.at < FRESH) return last.status;
  const status = await look();
  last = { at: Date.now(), command, status };
  return status;
}

export interface ConnectorAccess {
  /** The one tool that may be used. */
  allow: string[];
  /** All other tools that were on offer. They are taken away by name. */
  deny: string[];
  /** File with the settings that send every call through the gate. */
  settings: string;
}

export interface ClaudeTask {
  prompt: string;
  /** Rules that always hold. They reach Claude apart from the prompt. */
  rules: string;
  /** JSON schema of the answer. */
  answer: object | null;
  /** The vault. Claude cannot read outside of it. */
  cwd: string;
  /** One more folder it may read: the skill's own. */
  extra: string | null;
  /** Tools it may use, out of `TOOLS`. None at all when everything it needs is in the prompt. */
  tools?: string[];
  /** Reaches connectors of the founder's Claude account instead of the vault. See server/sources. */
  connector?: ConnectorAccess;
  model: string;
  /** In US dollars. Claude Code stops by itself when it is reached. */
  budget: number;
}

export const TOOLS = ['Glob', 'Grep', 'Read'];

export function claudeArgs({ rules, answer, extra, tools = TOOLS, connector, model, budget }: Omit<ClaudeTask, 'prompt' | 'cwd'>): string[] {
  return [
    '-p',
    '--restricted',
    // This leaves out every connector. Only a run that reads a source goes without it, and that one sees no notes.
    ...(connector ? ['--settings', connector.settings] : ['--strict-mcp-config']),
    '--no-session-persistence',
    ...['--tools', connector ? '' : tools.join(',')],
    ...(connector?.allow.length ? ['--allowedTools', ...connector.allow] : []),
    // Earlier drafts and the trash are no material, and the other two can hold secrets.
    ...['--disallowedTools', `Read(./${APP_DIR}/**)`, 'Read(./.git/**)', 'Read(**/.env*)', ...(connector?.deny ?? [])],
    ...['--permission-prompts', 'none'],
    ...(extra === null ? [] : ['--add-dir', extra]),
    ...['--max-budget-usd', String(budget)],
    ...['--output-format', 'stream-json', '--verbose', '--include-partial-messages'],
    ...(answer ? ['--json-schema', JSON.stringify(answer)] : []),
    ...['--append-system-prompt', rules],
    // As one argument, so that a name that starts with a dash cannot become an option of its own.
    ...(model ? [`--model=${model}`] : []),
  ];
}

/** All connectors are there before the first word, and every tool is listed by name. Atlas checks that list. */
const FOR_CONNECTORS = { MCP_CONNECTION_NONBLOCKING: '0', ENABLE_TOOL_SEARCH: 'false' };

export interface ClaudeProcess {
  /** Resolves when the process and everything it started has ended. */
  ended: Promise<{ code: number | null; errors: string }>;
  /** Ends the process and its children. */
  stop: () => void;
}

const MAX_LINE = 20 * 1024 * 1024;

/** Starts Claude Code with nothing but permission to read. Calls `onLine` with every line it prints. */
export function startClaude(file: string, task: ClaudeTask, onLine: (line: string) => void): ClaudeProcess {
  const { stdin, ...claude } = run(file, claudeArgs(task), task.cwd, task.connector ? FOR_CONNECTORS : {}, onLine);
  stdin.end(task.prompt);
  return claude;
}

export interface ClaudeTalk {
  /** The whole system prompt. */
  rules: string;
  /** An empty folder. */
  cwd: string;
  model: string;
  budget: number;
}

/** A conversation gets no tools at all, no connectors and nothing of what else is set up in Claude Code. All it can do is answer. */
export function talkArgs({ rules, model, budget }: Omit<ClaudeTalk, 'cwd'>): string[] {
  return [
    ...['-p', '--restricted', '--safe-mode', '--strict-mcp-config', '--no-session-persistence'],
    ...['--tools', ''],
    ...['--permission-prompts', 'none'],
    ...['--max-budget-usd', String(budget)],
    ...['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages'],
    // Thinking first would double the time until the first word.
    ...['--effort', 'low'],
    ...['--system-prompt', rules],
    ...(model ? [`--model=${model}`] : []),
  ];
}

export interface TalkProcess extends ClaudeProcess {
  say: (text: string) => void;
  /** Ends the answer, but not the conversation. */
  interrupt: () => void;
}

/** Starts Claude Code for a whole conversation. It stays open and answers one message after the other. */
export function startTalk(file: string, talk: ClaudeTalk, onLine: (line: string) => void): TalkProcess {
  const { stdin, ...claude } = run(file, talkArgs(talk), talk.cwd, {}, onLine);
  const send = (message: object): void => void (stdin.writable && stdin.write(`${JSON.stringify(message)}\n`));
  let count = 0;
  return {
    ...claude,
    say: (text) => send({ type: 'user', message: { role: 'user', content: text } }),
    interrupt: () => send({ type: 'control_request', request_id: `stop-${++count}`, request: { subtype: 'interrupt' } }),
  };
}

/** What a job works with: the browser, or this computer. Never both, so nothing on a page can reach a file. */
export type HandsPlace = { on: 'web' } | { on: 'mac'; settings: string; extra: string } | { on: 'mail'; settings: string } | { on: 'none' } | { on: 'research' };

export interface ClaudeHands extends Pick<ClaudeTask, 'prompt' | 'rules' | 'cwd' | 'model' | 'budget'> {
  place: HandsPlace;
  answer: object;
  /** Tools of the browser it may use, and those that are taken away. */
  allow: string[];
  deny: string[];
}

/** A job gets the browser or this computer, and nothing else. What nobody allowed is refused without a question. */
export function handsArgs({ rules, answer, allow, deny, place, model, budget }: Omit<ClaudeHands, 'prompt' | 'cwd'>): string[] {
  return [
    ...['-p', '--restricted', '--strict-mcp-config', '--no-session-persistence'],
    // The safe mode would switch off the check that every call on this computer has to pass.
    ...(place.on === 'web' ? ['--safe-mode', '--chrome', '--tools', '', '--allowedTools', ...allow] : place.on === 'mail' ? ['--chrome', '--settings', place.settings, '--tools', '', '--allowedTools', ...allow] : place.on === 'none' ? ['--safe-mode', '--no-chrome', '--tools', ''] : place.on === 'research' ? ['--safe-mode', '--no-chrome', '--tools', allow.join(','), '--allowedTools', ...allow] : ['--no-chrome', '--settings', place.settings, '--tools', allow.join(','), '--add-dir', place.extra]),
    ...(deny.length ? ['--disallowedTools', ...deny] : []),
    ...['--permission-prompts', 'none'],
    ...['--max-budget-usd', String(budget)],
    ...['--output-format', 'stream-json', '--verbose'],
    ...['--json-schema', JSON.stringify(answer)],
    ...['--effort', 'low', `--model=${model}`],
    ...['--system-prompt', rules],
  ];
}

export function startHands(file: string, task: ClaudeHands, onLine: (line: string) => void): ClaudeProcess {
  const { stdin, ...claude } = run(file, handsArgs(task), task.cwd, FOR_CONNECTORS, onLine);
  stdin.end(task.prompt);
  return claude;
}

function run(file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, onLine: (line: string) => void): ClaudeProcess & { stdin: Writable } {
  // A group of its own lets us end the children too. Never through a shell.
  const child = spawn(...launch(file, args), { cwd, env: { ...cleanEnv(process.env), ...env }, stdio: 'pipe', detached: !WINDOWS, windowsHide: true });
  const kill = (signal: NodeJS.Signals): void => {
    if (!child.pid) return;
    if (WINDOWS) execFile('taskkill', ['/pid', String(child.pid), '/t', '/f'], () => {});
    else {
      try {
        process.kill(-child.pid, signal);
      } catch {
        // Already gone.
      }
    }
  };

  let errors = '';
  child.stderr.setEncoding('utf8').on('data', (text: string) => (errors = (errors + text).slice(-4000)));
  createInterface({ input: child.stdout }).on('line', (line) => line.length < MAX_LINE && onLine(line));
  // It may end before it has read everything. That is not an error of its own.
  child.stdin.on('error', () => {});

  let force: NodeJS.Timeout | undefined;
  const ended = new Promise<{ code: number | null; errors: string }>((resolve) => {
    child.once('error', (error) => resolve({ code: null, errors: error.message }));
    child.once('exit', () => kill('SIGTERM'));
    child.once('close', (code) => {
      clearTimeout(force);
      resolve({ code, errors });
    });
  });
  return {
    stdin: child.stdin,
    ended,
    stop: () => {
      kill('SIGTERM');
      force ??= setTimeout(() => kill('SIGKILL'), 2000);
    },
  };
}
