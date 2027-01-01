import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { toDay } from '../../shared/dates.ts';
import type { JobEvent } from '../../shared/talk/jobs.ts';
import { plainUrl, readReport } from '../../shared/talk/research.ts';
import type { WorkspaceKind } from '../../shared/types.ts';
import { findClaude, NOT_FOUND, startHands } from '../claude.ts';
import { PROJECT } from '../project.ts';
import { ClaudeStream } from '../runs/stream.ts';
import { jobPrompt } from './hands.ts';
import { talkRules } from './prompt.ts';
import { countUsage } from './usage.ts';

/** It can search and read pages, and nothing else: no files, no commands, no browser with somebody's accounts. */
export const TOOLS_FOR_RESEARCH = ['WebSearch', 'WebFetch'];
const LONGEST = 12 * 60_000;

const text = { type: 'string' };
const LOOK = { type: 'object', properties: { answer: text }, required: ['answer'] };
const REPORT = {
  type: 'object',
  properties: { title: text, answer: text, report: text, sources: { type: 'array', items: { type: 'object', properties: { title: text, url: text }, required: ['title', 'url'] } } },
  required: ['title', 'answer', 'report', 'sources'],
};

export interface Question {
  said: string;
  before: string;
  /** What was found the last time, for a job that comes again. */
  soFar: string;
  /** With a note of it. Without one it is a quick look, and the small model does it. */
  isDeep: boolean;
}

/** Looks something up on the open web. Nothing of the notes goes with it, because a page could ask for them. */
export async function doResearch({ said, before, soFar, isDeep }: Question, kind: WorkspaceKind, tell: (event: JobEvent) => void, signal: AbortSignal): Promise<void> {
  const fail = (words: string): void => tell({ type: 'problem', text: words });
  const file = await findClaude();
  if (!file) return fail(NOT_FOUND);
  const rules = talkRules(await fs.readFile(nodePath.join(PROJECT, `templates/talk/${isDeep ? 'research' : 'look'}.md`), 'utf8'), kind);
  const own = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-job-'));
  const stream = new ClaudeStream({ vault: own, skill: null, tools: TOOLS_FOR_RESEARCH, onStep: () => {} });
  const seen = new Set<string>();
  const follow = follower(seen);
  let last = '';
  let isLate = false;
  try {
    if (signal.aborted) return;
    const claude = startHands(file, { prompt: jobPrompt({ said, before, soFar, calendar: '', alone: !isDeep && !!soFar }, new Date()), rules, answer: isDeep ? REPORT : LOOK, cwd: own, allow: TOOLS_FOR_RESEARCH, deny: [], place: { on: 'research' }, model: isDeep ? 'opus' : 'haiku', budget: isDeep ? 2 : 0.3 }, (line) => {
      if (!stream.read(line)) claude.stop();
      const step = follow(line);
      if (step && step !== last) tell({ type: 'step', text: (last = step) });
    });
    signal.addEventListener('abort', claude.stop, { once: true });
    const late = setTimeout(() => {
      isLate = true;
      claude.stop();
    }, LONGEST);
    const { code, errors } = await claude.ended;
    clearTimeout(late);
    await countUsage('jobs', stream.takeTokens());
    if (signal.aborted) return;
    if (!stream.output) return fail(isLate ? 'That took more than twelve minutes, so I stopped. Ask for a smaller part of it.' : stream.explain(code, errors));
    const report = isDeep ? readReport(stream.output, seen) : null;
    const answer = typeof stream.output.answer === 'string' ? stream.output.answer.replace(/[\p{Cc}\p{Cf}[\]<>|#^]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 1200) : '';
    if (!answer && !report) return fail('Nothing came of it. Ask again, with other words.');
    tell({ type: 'done', answer, question: '', page: '', events: [], payments: [], ...(report && { report: { ...report, day: toDay(new Date()) } }) });
  } finally {
    await fs.rm(own, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

/** Keeps the addresses that Claude really had before it, and says what it does. */
export function follower(seen: Set<string>): (line: string) => string | null {
  const asked = new Map<string, string>();
  return (line) => follow(line, seen, asked);
}

function follow(line: string, seen: Set<string>, asked: Map<string, string>): string | null {
  let event: { type?: string; message?: { content?: unknown } };
  try {
    event = JSON.parse(line) as typeof event;
  } catch {
    return null;
  }
  const blocks = Array.isArray(event.message?.content) ? (event.message.content as Record<string, unknown>[]) : [];
  // Results of a search come back as if somebody had said them.
  if (event.type === 'user') {
    for (const block of blocks.filter(({ type, is_error: isError }) => type === 'tool_result' && isError !== true)) {
      // A page does not always name its own address.
      const page = asked.get(String(block.tool_use_id));
      if (page) seen.add(page);
      for (const [found] of JSON.stringify(block.content ?? '').matchAll(/https?:\/\/[^\s"'\\<>)\]}]+/g)) {
        const url = plainUrl(found.replace(/[.,;:]+$/, ''));
        if (url && seen.size < 5000) seen.add(url);
      }
    }
    return null;
  }
  if (event.type !== 'assistant') return null;
  for (const { type, name, id, input } of blocks as { type?: string; name?: string; id?: string; input?: Record<string, unknown> }[]) {
    if (type !== 'tool_use') continue;
    if (name === 'WebSearch') return `Searching for ${String(input?.query ?? '').slice(0, 60)}`;
    if (name === 'WebFetch') {
      const url = plainUrl(String(input?.url ?? ''));
      if (url && id) asked.set(id, url);
      return url ? `Reading ${new URL(url).hostname}` : null;
    }
  }
  return null;
}
