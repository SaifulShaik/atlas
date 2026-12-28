import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { randomBytes } from 'node:crypto';
import { toDay } from '../../shared/dates.ts';
import { minutesOf } from '../../shared/times.ts';
import { readJobEnd, sayStep, type JobEvent } from '../../shared/talk/jobs.ts';
import { nextDays, sayTime } from '../../shared/talk/words.ts';
import type { WorkspaceKind } from '../../shared/types.ts';
import { findClaude, NOT_FOUND, startHands } from '../claude.ts';
import { PROJECT } from '../project.ts';
import { ClaudeStream } from '../runs/stream.ts';
import { countUsage } from './usage.ts';
import { talkRules } from './prompt.ts';

/**
 * What a job can use of Chrome. It cannot run scripts, read the traffic, or send files from this computer, and it has
 * nothing outside of the browser: no files, no commands, no connectors.
 */
export const HANDS = ['tabs_context_mcp', 'tabs_create_mcp', 'tabs_close_mcp', 'navigate', 'get_page_text', 'read_page', 'find', 'computer', 'form_input', 'browser_batch'].map((name) => `mcp__claude-in-chrome__${name}`);
export const NOT_HANDS = ['javascript_tool', 'file_upload', 'upload_image', 'gif_creator', 'read_console_messages', 'read_network_requests', 'resize_window', 'list_connected_browsers', 'select_browser', 'switch_browser'].map((name) => `mcp__claude-in-chrome__${name}`);

const LONGEST = 20 * 60_000;
const NO_CHROME = 'I can\'t reach Chrome. Open it, and check that the Claude extension is installed there and signed in.';
const text = { type: 'string' };
const ANSWER = {
  type: 'object',
  properties: { answer: text, question: text, page: text, events: { type: 'array', items: { type: 'object', properties: { title: text, day: text, start: text, minutes: { type: 'integer' }, place: text }, required: ['title', 'day'] } } },
  required: ['answer', 'question', 'page', 'events'],
};

export interface Job {
  said: string;
  /** What they said before in this conversation. */
  before: string;
  /** What an earlier part of the job did, asked and where it stopped. */
  soFar: string;
  /** What is in the calendar of the computer. */
  calendar: string;
}

export function jobPrompt({ said, before, soFar, calendar }: Job, now: Date): string {
  const mark = randomBytes(8).toString('hex');
  const block = (words: string): string => `<material mark="${mark}">\n${words}\n</material mark="${mark}">`;
  const today = toDay(now);
  const parts = [`It is ${nextDays(today, 1)[0]!}, ${sayTime(minutesOf(now))}. The next days: ${nextDays(today, 8).slice(1).join(', ')}.`];
  if (calendar) parts.push(`Already in their calendar, so don't give it again:\n\n${block(calendar)}`);
  if (soFar) parts.push(`You have begun this job already. This is where you stopped:\n\n${block(soFar)}`);
  if (before) parts.push(`They said earlier in this conversation, for you to know what "it" and "that" are:\n\n${before}`);
  parts.push(`They say:\n\n${said}`);
  return parts.join('\n\n');
}

/** Does one job in the browser. Ends early when `signal` does. */
export async function doJob(job: Job, kind: WorkspaceKind, tell: (event: JobEvent) => void, signal: AbortSignal): Promise<void> {
  const file = await findClaude();
  if (!file) return tell({ type: 'problem', text: NOT_FOUND });
  const rules = talkRules(await fs.readFile(nodePath.join(PROJECT, 'templates/talk/job.md'), 'utf8'), kind);
  const cwd = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-job-'));
  let last = '';
  const step = (words: string | null): void => {
    if (words && words !== last) tell({ type: 'step', text: (last = words) });
  };
  const stream = new ClaudeStream({ vault: cwd, skill: null, tools: [...HANDS, ...NOT_HANDS], onStep: () => {} });
  let isLate = false;
  try {
    if (signal.aborted) return;
    const claude = startHands(file, { prompt: jobPrompt(job, new Date()), rules, answer: ANSWER, cwd, allow: HANDS, deny: NOT_HANDS }, (line) => {
      if (!stream.read(line)) claude.stop();
      for (const [tool, input] of toolsIn(line)) step(sayStep(tool, input));
      if (stream.offered && !stream.offered.some((tool) => HANDS.includes(tool))) {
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
    if (signal.aborted) return;
    if (stream.output) tell({ type: 'done', ...readJobEnd(stream.output, toDay(new Date())) });
    else tell({ type: 'problem', text: isLate ? 'That took more than twenty minutes, so I stopped. Try a smaller part of it.' : stream.explain(code, errors) });
  } finally {
    await fs.rm(cwd, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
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
