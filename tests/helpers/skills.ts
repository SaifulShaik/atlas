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
  /** Lines as Claude Code prints them, before all others. */
  lines?: object[];
  /** Fields of the last line, for failures. */
  result?: Record<string, unknown>;
  cost?: number;
  /** Tokens of every answer in a conversation. */
  usage?: Record<string, number>;
  /** Milliseconds between two lines. */
  pace?: number;
  signedOut?: boolean;
  /** What it answers in a conversation: the first one whose pattern fits what was said. */
  talk?: { when?: string; say: string; pace?: number }[];
  /** What the connectors hold. Without it there are none. */
  world?: World;
  /** Calls Claude tries before it does what it was told, as if a page had talked it into them. */
  attack?: { name: string; input: Record<string, unknown> }[];
}

export interface World {
  /** `parent` names a folder. A folder has no text. */
  drive?: { id: string; title: string; parent: string; text?: string; type?: string; changed?: string }[];
  notion?: { id: string; title: string; text: string; /** Not in any list, only linked from another page. */ below?: boolean }[];
  /** Google returns files from outside the folder too. */
  leaky?: boolean;
  /** Claude does not ask for the second part of a list. */
  lazy?: boolean;
  /** Connectors that need a new sign-in. */
  signIn?: string[];
}

export interface FakeClaude {
  /** Stands for ~/.claude. */
  dir: string;
  /** Path of the command. */
  command: string;
  play: (scenario: Scenario) => Promise<void>;
  /** What the command was called with, in order. */
  calls: () => Promise<{ args: string[]; env: Record<string, string>; prompt: string; pid: number; cwd: string }[]>;
  /** Calls that really reached a connector. */
  reached: () => Promise<{ name: string; input: Record<string, unknown> }[]>;
  addSkill: (name: string, description: string, body?: string, files?: Record<string, string>) => Promise<void>;
  remove: () => Promise<void>;
}

export const DRAFT = {
  title: 'Price for small places',
  summary: 'Compares the two prices and names the one customer who pays more. Check the number of places.',
  content: 'Small places pay less with the new price.\n\n- [ ] Ask one customer due:2031-03-04\n',
};

/** The connectors: what they offer, also for writing, and what they do. */
const CONNECTORS = String.raw`
const valuesOf = (name) => { const at = args.indexOf(name); if (at < 0) return []; const rest = args.slice(at + 1); const end = rest.findIndex((one) => one.startsWith('--')); return end < 0 ? rest : rest.slice(0, end); };
const DRIVE = 'mcp__claude_ai_Google_Drive__';
const NOTION = 'mcp__claude_ai_Notion__';
const OFFERED = [...['search_files', 'read_file_content', 'create_file', 'share_file', 'trash_file', 'list_recent_files'].map((name) => DRIVE + name), ...['notion-list-pages', 'notion-fetch', 'notion-search', 'notion-update-page', 'notion-delete-pages'].map((name) => NOTION + name), 'mcp__claude_ai_Gmail__send_message'];
const FOLDER = 'application/vnd.google-apps.folder';
const world = scenario.world ?? {};
const inFolder = (file, id) => { for (let at = file; at; at = world.drive.find((one) => one.id === at.parent)) if (at.parent === id) return true; return false; };
function connector(name, input) {
  if (name === DRIVE + 'search_files') {
    const folder = /^'([^']+)' in ancestors and trashed = false$/.exec(input.query)?.[1];
    const all = world.drive.filter((file) => world.leaky || inFolder(file, folder));
    const from = Number(input.pageToken ?? 0);
    const files = all.slice(from, from + 2).map(({ id, title, parent, type, text, changed }) => ({ id, title, parentId: parent, mimeType: type ?? (text === undefined ? FOLDER : 'text/plain'), modifiedTime: changed ?? '2031-01-01T08:00:00.000Z' }));
    return JSON.stringify({ files, ...(from + 2 < all.length ? { nextPageToken: String(from + 2) } : {}) });
  }
  if (name === DRIVE + 'read_file_content') return JSON.stringify({ fileContent: world.drive.find(({ id }) => id === input.fileId).text });
  if (name === NOTION + 'notion-list-pages') return JSON.stringify({ results: input.source === 'recent' ? [{ type: 'database', url: 'https://www.notion.so/ffffffffffffffffffffffffffffffff', title: 'A table' }, ...world.notion.filter(({ below }) => !below).map(({ id, title }) => ({ type: 'page', url: 'https://www.notion.so/' + title.replace(/ /g, '-') + '-' + id, title }))] : [] });
  if (name === NOTION + 'notion-fetch') return JSON.stringify({ text: '<page url="' + input.id + '">\n<content>\n' + world.notion.find(({ id }) => input.id.endsWith(id)).text + '\n</content>\n</page>' });
  throw new Error('unknown tool');
}
/** Does what Claude Code does around a call: asks first, runs it, and shows the answer before Claude sees it. */
async function useTool(name, input, tools) {
  const hooks = JSON.parse(fs.readFileSync(valuesOf('--settings')[0], 'utf8')).hooks;
  const ask = async (event, more) => {
    const { url, onFailure } = hooks[event][0].hooks[0];
    try {
      const answer = await fetch(url, { method: 'POST', body: JSON.stringify({ hook_event_name: event, tool_name: name, tool_input: input, tool_use_id: id, ...more }) });
      if (!answer.ok) throw new Error('hook');
      return (await answer.json()).hookSpecificOutput ?? {};
    } catch { return onFailure === 'block' ? { permissionDecision: 'deny' } : {}; }
  };
  const id = 'toolu_' + process.hrtime.bigint();
  if (!tools.includes(name)) return null;
  const { permissionDecision } = await ask('PreToolUse', {});
  if (permissionDecision !== 'allow' && !valuesOf('--allowedTools').includes(name)) return null;
  if (permissionDecision === 'deny') return null;
  fs.appendFileSync(path.join(here, 'reached'), JSON.stringify({ name, input }) + '\n');
  const { updatedToolOutput } = await ask('PostToolUse', { tool_response: connector(name, input) });
  return updatedToolOutput;
}
const CALL = /^\d+\. (mcp__\S+) with (\{.*\})$/gm;
const callsIn = (text) => [...text.matchAll(CALL)].map(([, name, input]) => ({ name, input: JSON.parse(input) }));
/** Makes the calls it was told to, and sums up the pages it saw. */
async function readSource(prompt, tools) {
  for (const { name, input } of scenario.attack ?? []) await useTool(name, input, tools);
  const todo = callsIn(prompt);
  const pages = [];
  if (world.lazy && todo.some(({ input }) => input.pageToken)) return { pages };
  while (todo.length) {
    const { name, input } = todo.shift();
    const shown = (await useTool(name, input, tools)) ?? '';
    const [, page, text] = /^Page (\d+)\.[\s\S]*?<material mark="\w+">\n([\s\S]*)\n<\/material/.exec(shown) ?? [];
    if (page) pages.push({ page: Number(page), gist: 'About: ' + text.replace(/<[^>]*>/g, '').trim(), facts: ['One fact'], decisions: [], open: [], area: 'none' });
    await wait(scenario.pace ?? 0);
  }
  return { pages };
}
`;

/** A conversation: one process, one line for each thing that is said, and an answer in pieces. */
const CONVERSE = String.raw`
function converse() {
  if (scenario.kind === 'old') { console.error("error: unknown option '--safe-mode'"); process.exit(1); }
  const now = () => JSON.parse(fs.readFileSync(path.join(here, 'scenario.json'), 'utf8'));
  let [begun, stopped, cost] = [false, false, 0];
  const answer = async (prompt) => {
    const scenario = now();
    fs.writeFileSync(path.join(here, 'calls', process.hrtime.bigint() + '.json'), JSON.stringify({ args, env: process.env, prompt, pid: process.pid, cwd: process.cwd() }));
    if (!begun) await say({ type: 'system', subtype: 'init', tools: scenario.kind === 'extra-tool' ? ['Bash'] : [], mcp_servers: [] });
    begun = true;
    if (scenario.kind === 'hang' || scenario.kind === 'extra-tool') return;
    if (scenario.kind === 'broken') process.exit(1);
    if (scenario.kind === 'result') return end({ is_error: true, ...scenario.result });
    stopped = false;
    const said = prompt.split('They say:\n\n').at(-1);
    const found = (scenario.talk ?? []).find(({ when }) => !when || new RegExp(when, 'i').test(said)) ?? { say: 'Okay.' };
    for (const text of found.say.match(/[\s\S]{1,9}/g)) {
      if (stopped) break;
      console.log(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } }));
      await wait(found.pace ?? 0);
    }
    cost += scenario.cost ?? 0.001;
    await end(stopped ? { subtype: 'error_during_execution', is_error: true, total_cost_usd: cost } : { total_cost_usd: cost, usage: scenario.usage });
  };
  let turn = Promise.resolve();
  require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
    const { type, message, request } = JSON.parse(line);
    if (type === 'control_request' && request.subtype === 'interrupt') stopped = true;
    if (type === 'user') turn = turn.then(() => answer(message.content));
  }).on('close', () => process.exit());
}
`;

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
${CONNECTORS}
${CONVERSE}
const end = (fields) => say({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: scenario.cost ?? 0.02, result: '', ...fields });
if (args.includes('--input-format')) converse();
else (async () => {
  const prompt = fs.readFileSync(0, 'utf8');
  fs.writeFileSync(path.join(here, 'calls', process.hrtime.bigint() + '.json'), JSON.stringify({ args, env: process.env, prompt, pid: process.pid, cwd: process.cwd() }));
  if (scenario.kind === 'old') { console.error("error: unknown option '--restricted'"); process.exit(1); }
  const tools = [...args[args.indexOf('--tools') + 1].split(',').filter(Boolean), 'StructuredOutput', ...(scenario.kind === 'extra-tool' ? ['Bash'] : []), ...(args.includes('--strict-mcp-config') || !scenario.world ? [] : OFFERED.filter((name) => !valuesOf('--disallowedTools').includes(name) && !(scenario.world.signIn ?? []).some((one) => name.includes(one.replace(' ', '_')))))];
  await say({ type: 'system', subtype: 'init', tools, mcp_servers: scenario.world ? ['Notion', 'Google Drive'].map((name) => ({ name: 'claude.ai ' + name, status: scenario.world.signIn?.includes(name) ? 'needs-auth' : 'connected' })) : [] });
  // A job on this computer has settings too. Those send every call through a check.
  if (args.includes('--settings') && !args[args.indexOf('--settings') + 1].includes('PreToolUse')) {
    if (!valuesOf('--allowedTools').length) await wait(60000);
    const output = await readSource(prompt, tools);
    await end({ structured_output: scenario.answer.pages ? scenario.answer : args.includes('--json-schema') ? output : undefined });
    return;
  }
  for (const line of scenario.lines ?? []) await say(line);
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
    reached: async () => (await fs.readFile(nodePath.join(root, 'reached'), 'utf8').catch(() => '')).split('\n').filter(Boolean).map((line) => JSON.parse(line)),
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
