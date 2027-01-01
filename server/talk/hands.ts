import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { randomBytes } from 'node:crypto';
import { toDay } from '../../shared/dates.ts';
import { minutesOf } from '../../shared/times.ts';
import { readJobEnd, sayStep, type JobEvent } from '../../shared/talk/jobs.ts';
import { nextDays, sayTime } from '../../shared/talk/words.ts';
import type { MailAccount, WorkspaceKind } from '../../shared/types.ts';
import { findClaude, NOT_FOUND, startHands } from '../claude.ts';
import { PROJECT } from '../project.ts';
import { ClaudeStream, LIMIT_REACHED } from '../runs/stream.ts';
import { judge, SECRET_RULES } from './guard.ts';
import { addressOf, judgeMail } from './mail.ts';
import { Before } from './undo.ts';
import { openWatch } from './watch.ts';
import { countUsage } from './usage.ts';
import { talkRules } from './prompt.ts';

/**
 * What a job can use of Chrome. It cannot run scripts, read the traffic, or send files from this computer, and it has
 * nothing outside of the browser: no files, no commands, no connectors.
 */
export const HANDS = ['tabs_context_mcp', 'tabs_create_mcp', 'tabs_close_mcp', 'navigate', 'get_page_text', 'read_page', 'find', 'computer', 'form_input', 'browser_batch'].map((name) => `mcp__claude-in-chrome__${name}`);
export const NOT_HANDS = ['javascript_tool', 'file_upload', 'upload_image', 'gif_creator', 'read_console_messages', 'read_network_requests', 'resize_window', 'list_connected_browsers', 'select_browser', 'switch_browser'].map((name) => `mcp__claude-in-chrome__${name}`);

/** Only looks: no clicks and no typing. A page that fools the small model gets nothing out of it. */
export const EYES = HANDS.filter((name) => !/(?:computer|form_input|browser_batch)$/.test(name));
/** What a job on this computer can use. Every call passes server/talk/guard.ts first. */
export const TOOLS_ON_MAC = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash'];

/** Without anybody there it cannot change a file or run a program. */
const LOOKS_ON_MAC = ['Read', 'Glob', 'Grep'];

const LONGEST = 20 * 60_000;
const NO_CHROME = "I can't reach Chrome. Open it, and check that the Claude extension is installed there and signed in.";
const text = { type: 'string' };
const events = { type: 'array', items: { type: 'object', properties: { title: text, day: text, start: text, minutes: { type: 'integer' }, place: text }, required: ['title', 'day'] } };
const payments = { type: 'array', items: { type: 'object', properties: { what: text, amount: { type: 'number' }, currency: text, day: text, every: text }, required: ['what', 'amount', 'day'] } };
const ANSWERS = {
  mail: { type: 'object', properties: { answer: text, question: text, page: text, events, payments }, required: ['answer', 'question', 'page', 'events', 'payments'] },
  web: { type: 'object', properties: { answer: text, question: text, page: text, events, stuck: { type: 'boolean' } }, required: ['answer', 'question', 'page', 'events', 'stuck'] },
  mac: { type: 'object', properties: { answer: text, question: text, stuck: { type: 'boolean' } }, required: ['answer', 'question', 'stuck'] },
};

export interface Job {
  on: 'web' | 'mac' | 'mail';
  /** The mailbox, for a job in one. */
  account?: MailAccount;
  /** Worth the large model. The small one does the rest for a fraction, and passes on what it cannot do. */
  hard: boolean;
  /** Nobody is there. It only looks and tells, and asks nothing. */
  alone?: boolean;
  /** They said yes to what was asked before. */
  yes: boolean;
  said: string;
  /** What they said before in this conversation. */
  before: string;
  /** What an earlier part of the job did, asked and where it stopped. */
  soFar: string;
  /** Notes in Atlas that may be meant. */
  notes?: string[];
  /** What they told Atlas to remember. A job on the web never gets it, because a page could ask for it. */
  memory?: string[];
  /** What is in the calendar of the computer. */
  calendar: string;
}

export function jobPrompt({ said, before, soFar, calendar, notes, account, memory, alone }: Pick<Job, 'alone' | 'memory' | 'account' | 'said' | 'before' | 'soFar' | 'calendar' | 'notes'>, now: Date): string {
  const mark = randomBytes(8).toString('hex');
  const block = (words: string): string => `<material mark="${mark}">\n${words}\n</material mark="${mark}">`;
  const today = toDay(now);
  const parts = [`It is ${nextDays(today, 1)[0]!}, ${sayTime(minutesOf(now))}. The next days: ${nextDays(today, 8).slice(1).join(', ')}.`];
  if (account) parts.push(`The mailbox they named: ${account.name}, ${account.address}. It opens at ${addressOf(account)}`);
  if (calendar) parts.push(`Already in their calendar, so don't give it again:\n\n${block(calendar)}`);
  if (memory?.length) parts.push(`They told you about themselves:\n\n${block(memory.join('\n'))}`);
  if (notes?.length) parts.push(`Notes in Atlas with a name like that:\n\n${block(notes.join('\n'))}`);
  if (alone) parts.push('They asked for this to be done again and again, and nobody is there now. Only look and tell: change, send, book and delete nothing. Leave "question" empty.');
  if (alone && soFar) parts.push(`This is what you told them the last time. Say only what is new since then, and if nothing is, say that in one short sentence:\n\n${block(soFar)}`);
  else if (soFar) parts.push(`You have begun this job already. This is where you stopped:\n\n${block(soFar)}`);
  if (before) parts.push(`They said earlier in this conversation, for you to know what "it" and "that" are:\n\n${before}`);
  parts.push(`They say:\n\n${said}`);
  return parts.join('\n\n');
}

/** Does one job. Ends early when `signal` does. */
export async function doJob(job: Job, { kind, path: notes }: { kind: WorkspaceKind; path: string }, tell: (event: JobEvent) => void, signal: AbortSignal): Promise<void> {
  const isDone = await attempt(job, kind, notes, tell, signal);
  if (isDone || signal.aborted) return;
  if (job.alone) return tell({ type: 'problem', text: "I couldn't do that by only looking. Ask me for it when you are here." });
  await attempt({ ...job, hard: true }, kind, notes, tell, signal);
}

/** False when the small model could not do it, and the large one should. */
async function attempt(job: Job, kind: WorkspaceKind, notes: string, tell: (event: JobEvent) => void, signal: AbortSignal): Promise<boolean> {
  const file = await findClaude();
  const fail = (words: string): true => {
    tell({ type: 'problem', text: words });
    return true;
  };
  if (!file) return fail(NOT_FOUND);
  const { on, hard, account } = job;
  if (on === 'mail' && !account) return fail('Tell me which mailbox you mean.');
  const template = await fs.readFile(nodePath.join(PROJECT, `templates/talk/${{ web: 'job', mac: 'mac', mail: 'mail' }[on]}.md`), 'utf8');
  const rules = talkRules(template, kind).replaceAll('{{notes}}', () => notes).replaceAll('{{inbox}}', () => (job.account ? addressOf(job.account) : ''));
  // A job in the browser begins in an empty folder. One on this computer begins at home.
  const own = on !== 'mac' ? await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-job-')) : null;
  const before = new Before();
  const rulesOnMac = { roots: [os.homedir(), notes], yes: job.yes };
  const watch = on === 'mac' ? await openWatch((tool, input) => judge(tool, input, rulesOnMac), before) : account ? await openWatch((tool, input) => judgeMail(tool, input, account)) : null;
  let last = '';
  const step = (words: string | null): void => {
    if (words && words !== last) tell({ type: 'step', text: (last = words) });
  };
  const allow = on === 'mac' ? (job.alone ? LOOKS_ON_MAC : TOOLS_ON_MAC) : hard ? HANDS : EYES;
  const deny = on === 'mac' ? SECRET_RULES : [...NOT_HANDS, ...HANDS.filter((name) => !allow.includes(name))];
  const stream = new ClaudeStream({ vault: own ?? os.homedir(), skill: null, tools: on === 'mac' ? TOOLS_ON_MAC : [...HANDS, ...NOT_HANDS], onStep: () => {} });
  let isLate = false;
  try {
    if (signal.aborted) return true;
    const place = !watch ? { on: 'web' as const } : on === 'mail' ? { on, settings: watch.settings } : { on: 'mac' as const, settings: watch.settings, extra: notes };
    // Pages can try to talk a small model into something, so it only looks. The large one withstands that better.
    const claude = startHands(file, { prompt: jobPrompt(job, new Date()), rules, answer: ANSWERS[on], cwd: own ?? os.homedir(), allow, deny, place, model: hard ? 'opus' : 'haiku', budget: hard ? 4 : 0.3 }, (line) => {
      if (!stream.read(line)) claude.stop();
      for (const [tool, input] of toolsIn(line)) step(sayStep(tool, input));
      if (on !== 'mac' && stream.offered && !stream.offered.some((tool) => HANDS.includes(tool))) {
        stream.problem ??= NO_CHROME;
        claude.stop();
      }
    });
    signal.addEventListener('abort', claude.stop, { once: true });
    const late = setTimeout(() => {
      isLate = true;
      claude.stop();
    }, LONGEST);
    const { code, errors } = await claude.ended;
    clearTimeout(late);
    // Also when somebody stopped it.
    await countUsage('jobs', stream.takeTokens());
    if (signal.aborted) return true;
    const isUntouched = before.count === 0;
    if (!hard && isUntouched && (stream.output?.stuck === true || (!stream.output && !isLate && stream.problem !== NO_CHROME && stream.problem !== LIMIT_REACHED))) return false;
    if (!stream.output) return fail(isLate ? 'That took more than twenty minutes, so I stopped. Try a smaller part of it.' : stream.explain(code, errors));
    tell({ type: 'done', ...readJobEnd(stream.output, toDay(new Date())), ...(before.count && { undo: before.id }) });
    return true;
  } finally {
    watch?.close();
    await before.close();
    if (own) await fs.rm(own, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

function toolsIn(line: string): [string, Record<string, unknown>][] {
  try {
    const event = JSON.parse(line) as { type?: string; message?: { content?: { type: string; name: string; input: Record<string, unknown> }[] } };
    return event.type === 'assistant' ? (event.message?.content ?? []).filter(({ type }) => type === 'tool_use').map(({ name, input }) => [name, input ?? {}]) : [];
  } catch {
    return [];
  }
}
