import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';

/** Skills nobody has installed: name, description, and scripts for some. */
export const SKILLS: Record<string, { description: string; body?: string; files?: Record<string, string> }> = {
  'price-check': {
    description: 'Compare pricing tiers and packages with what customers pay today. Use when asked to review a price, plan a price increase or choose a value metric. Not for invoices.',
    body: '# Price check\n\nWork out who pays more and who pays less.\n\n1. Read what customers pay now.\n2. Compare it with the new price.\n3. Name the risks.\n\n| Plan | Fits |\n| --- | --- |\n| Small | One place |\n| Large | Many places |\n',
    files: { 'references/value-metrics.md': '# Value metrics\n\nPer place beats per person.\n', 'scripts/tiers.py': 'print("never run")\n' },
  },
  'interview-notes': { description: 'Turn raw notes from user research into themes, quotes and open questions. Use after a round of discovery calls about the product.' },
  'bug-hunt': { description: 'Find and fix a bug in a codebase: reproduce it, write a failing test, repair the code.', files: { 'scripts/run.sh': 'echo never\n' } },
  'landing-page-copy': { description: 'Write the words for a landing page: headline, proof and one call to action. Use for any marketing page or campaign.' },
  'newsletter-draft': { description: 'Draft a monthly newsletter with one idea, one link and one question. Use for marketing emails to subscribers.' },
  'follow-up-email': { description: 'Write a short follow-up to a prospect after a sales call. Use when a deal went quiet.' },
  'proposal-outline': { description: 'Outline a sales proposal: the problem, the offer, the price and the next step.' },
  'month-close': { description: 'Run the month-end close: invoices, expenses, cash flow and a short finance summary.', files: { 'close.py': 'print("never run")\n' } },
  'privacy-check': { description: 'Check a process against GDPR: what data, why, how long, and who else sees it. Not for legal advice.' },
  'interview-plan': { description: 'Plan a hiring loop for a new role: questions, exercises and a scorecard for every interviewer.' },
  'book-notes': { description: 'Summarize a book, paper or article into notes with the claims, the evidence and what to try.' },
  'board-update': { description: 'Write the board update: numbers, wins, worries and the decisions you need from investors.' },
  'week-in-review': { description: 'Look back at one week and choose three things for the next.' },
};

const skillFile = (name: string, description: string, body: string): string => `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${body}`;

/** What the stand-in for Claude Code does when it is asked for a draft. */
export interface Scenario {
  kind: 'draft' | 'hang' | 'stubborn' | 'child' | 'broken' | 'no-answer' | 'result' | 'old' | 'offline' | 'bad-key' | 'extra-tool';
  /** Any shape: a draft for a skill, something else for what Atlas asks itself. */
  answer?: Record<string, unknown>;
  /** Tool calls before the answer. */
  reads?: { name: string; input: Record<string, string> }[];
  /** Fields of the last line, for failures. */
  result?: Record<string, unknown>;
  cost?: number;
  /** Milliseconds between two lines. */
  pace?: number;
  signedOut?: boolean;
}

export interface FakeClaude {
  /** Stands for ~/.claude. */
  dir: string;
  /** Path of the command. */
  command: string;
  play: (scenario: Scenario) => Promise<void>;
  /** What the command was called with, in order. */
  calls: () => Promise<{ args: string[]; env: Record<string, string>; prompt: string; pid: number; cwd: string }[]>;
  addSkill: (name: string, description: string, body?: string, files?: Record<string, string>) => Promise<void>;
  remove: () => Promise<void>;
}

export const DRAFT = {
  title: 'Price for small places',
  summary: 'Compares the two prices and names the one customer who pays more. Check the number of places.',
  content: 'Small places pay less with the new price.\n\n- [ ] Ask one customer due:2031-03-04\n',
};

const SCRIPT = String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const here = __dirname;
const args = process.argv.slice(2);
const scenario = JSON.parse(fs.readFileSync(path.join(here, 'scenario.json'), 'utf8'));
if (args[0] === '--version') { console.log('9.9.9 (Claude Code)'); process.exit(); }
if (args[0] === 'auth') { console.log(JSON.stringify({ loggedIn: !scenario.signedOut, email: 'someone@example.com' })); process.exit(scenario.signedOut ? 1 : 0); }
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
const say = async (line) => { console.log(JSON.stringify(line)); await wait(scenario.pace ?? 0); };
const end = (fields) => say({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: scenario.cost ?? 0.02, result: '', ...fields });
(async () => {
  const prompt = fs.readFileSync(0, 'utf8');
  fs.writeFileSync(path.join(here, 'calls', process.hrtime.bigint() + '.json'), JSON.stringify({ args, env: process.env, prompt, pid: process.pid, cwd: process.cwd() }));
  if (scenario.kind === 'old') { console.error("error: unknown option '--restricted'"); process.exit(1); }
  const tools = [...args[args.indexOf('--tools') + 1].split(',').filter(Boolean), 'StructuredOutput', ...(scenario.kind === 'extra-tool' ? ['Bash'] : [])];
  await say({ type: 'system', subtype: 'init', tools, mcp_servers: [] });
  for (const { name, input } of scenario.reads ?? []) await say({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
  if (scenario.kind === 'stubborn') process.on('SIGTERM', () => {});
  if (['hang', 'stubborn', 'extra-tool'].includes(scenario.kind)) await wait(60000);
  if (scenario.kind === 'child') {
    const child = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'inherit' });
    fs.writeFileSync(path.join(here, 'child'), String(child.pid));
    await wait(60000);
  }
  if (scenario.kind === 'bad-key') for (let i = 1; i <= 10; i++) { await say({ type: 'system', subtype: 'api_retry', attempt: i, error_status: 401, error: 'authentication_failed' }); await wait(200); }
  if (scenario.kind === 'offline') { await say({ type: 'system', subtype: 'api_retry', attempt: 1, error_status: null, error: 'unknown' }); await end({ is_error: true, result: "Can't reach the API server (ENOTFOUND)" }); process.exit(1); }
  if (scenario.kind === 'broken') { process.stdout.write('{"type":"result","subtype":"succ'); process.exit(0); }
  if (scenario.kind === 'no-answer') { await end({ result: 'Here you go.' }); process.exit(0); }
  if (scenario.kind === 'result') { await end({ is_error: true, ...scenario.result }); process.exit(1); }
  await say({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'tool_use', name: 'StructuredOutput' } } });
  await say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'StructuredOutput', input: scenario.answer }] } });
  await end({ structured_output: scenario.answer });
})();
`;

/** Makes a folder with invented skills and a stand-in for the `claude` command, and points Atlas to both. */
export async function fakeClaude(skills = SKILLS): Promise<FakeClaude> {
  const root = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-claude-'));
  const dir = nodePath.join(root, 'home');
  const command = nodePath.join(root, process.platform === 'win32' ? 'claude.cjs' : 'claude');
  await fs.mkdir(nodePath.join(root, 'calls'));
  await fs.writeFile(command, SCRIPT, { mode: 0o755 });
  const play = (scenario: Scenario): Promise<void> => fs.writeFile(nodePath.join(root, 'scenario.json'), JSON.stringify({ answer: DRAFT, ...scenario }));
  await play({ kind: 'draft' });
  const addSkill: FakeClaude['addSkill'] = async (name, description, body = `# ${name}\n\nDo it step by step.\n`, files = {}) => {
    for (const [path, content] of Object.entries({ 'SKILL.md': skillFile(name, description, body), ...files })) {
      const full = nodePath.join(dir, 'skills', name, path);
      await fs.mkdir(nodePath.dirname(full), { recursive: true });
      await fs.writeFile(full, content);
    }
  };
  for (const [name, { description, body, files }] of Object.entries(skills)) await addSkill(name, description, body, files);
  const { ATLAS_CLAUDE_DIR: dirBefore, ATLAS_CLAUDE: commandBefore } = process.env;
  process.env.ATLAS_CLAUDE_DIR = dir;
  process.env.ATLAS_CLAUDE = command;
  return {
    dir,
    command,
    play,
    addSkill,
    calls: async () => {
      const names = (await fs.readdir(nodePath.join(root, 'calls'))).sort((a, b) => a.length - b.length || a.localeCompare(b));
      return Promise.all(names.map(async (name) => JSON.parse(await fs.readFile(nodePath.join(root, 'calls', name), 'utf8'))));
    },
    remove: async () => {
      for (const [name, value] of Object.entries({ ATLAS_CLAUDE_DIR: dirBefore, ATLAS_CLAUDE: commandBefore })) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      // Windows lets go of a finished program's files a little later.
      await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}
