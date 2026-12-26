import { afterEach, describe, expect, it, vi } from 'vitest';
import { claudeArgs } from '../../server/claude.ts';
import { driveConnector, folderId } from '../../server/sources/drive.ts';
import { Gate, type Call } from '../../server/sources/gate.ts';
import { notionConnector, pageId } from '../../server/sources/notion.ts';
import { harmless, summaryNote } from '../../server/sources/summary.ts';

const FOLDER = 'folder-airfield';

describe('the gate', () => {
  const CALL: Call = { tool: 'mcp__a__read', input: { id: 'one', deep: { b: 1, a: 2 } } };
  let gate: Gate;
  afterEach(() => gate.close());

  const urlOf = (one: Gate): string => (one.settings() as { hooks: { PreToolUse: { hooks: { url: string }[] }[] } }).hooks.PreToolUse[0]!.hooks[0]!.url;
  const send = async (event: object, url = urlOf(gate)) => {
    const answer = await fetch(url, { method: 'POST', body: JSON.stringify(event) });
    return { status: answer.status, body: answer.ok ? (await answer.json()).hookSpecificOutput : null };
  };
  const before = (tool_name: string, tool_input: unknown, tool_use_id: unknown = 'a') => send({ hook_event_name: 'PreToolUse', tool_name, tool_input, tool_use_id });
  const after = (tool_name: string, tool_input: unknown, tool_use_id = 'a') => send({ hook_event_name: 'PostToolUse', tool_name, tool_input, tool_use_id, tool_response: 'RAW' });

  it('lets exactly the planned call through, once', async () => {
    gate = await Gate.open([CALL], () => ({ show: 'SHOWN' }));
    for (const [tool, input] of [
      ['mcp__a__write', CALL.input],
      ['mcp__a__read', { id: 'two', deep: { b: 1, a: 2 } }],
      ['mcp__a__read', { ...CALL.input, more: true }],
      ['mcp__a__read', { id: 'one' }],
      ['mcp__a__read', null],
      ['Bash', { command: 'ls' }],
    ] as const) expect((await before(tool, input)).body.permissionDecision).toBe('deny');
    expect((await before('mcp__a__read', { deep: { a: 2, b: 1 }, id: 'one' })).body.permissionDecision).toBe('allow');
    expect(gate.done).toBe(false);
    expect((await after('mcp__a__read', CALL.input)).body.updatedToolOutput).toBe('SHOWN');
    expect(gate.done).toBe(true);
    expect((await before('mcp__a__read', CALL.input, 'b')).body.permissionDecision).toBe('deny');
  });

  it('answers only under its secret address, and always blocks when it cannot answer', async () => {
    gate = await Gate.open([CALL], () => ({ show: '' }));
    const url = urlOf(gate);
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{48}$/);
    expect((await send({ hook_event_name: 'PreToolUse' }, url.slice(0, -1))).status).toBe(404);
    expect((await fetch(url, { method: 'POST', body: 'no json' })).status).toBe(400);
    expect(JSON.stringify(gate.settings()).match(/"onFailure":"block"/g)).toHaveLength(3);
  });

  it('ends everything when something ran that it never allowed, or after many wrong calls', async () => {
    const look = vi.fn(() => ({ show: 'SHOWN' }));
    gate = await Gate.open([CALL], look);
    gate.onBroken = vi.fn();
    expect((await after('mcp__a__write', { text: 'x' })).body.updatedToolOutput).toBe('');
    expect(gate.onBroken).toHaveBeenCalledTimes(1);
    expect(look).not.toHaveBeenCalled();
    for (let i = 0; i < 8; i++) await before('mcp__a__write', {});
    expect(gate.onBroken).toHaveBeenCalledTimes(2);
  });
});

it('gives a run with a connector no built-in tool, and a run without one no connector', () => {
  const task = { rules: '', answer: null, extra: null, model: 'haiku', budget: 1 };
  const reads = claudeArgs({ ...task, connector: { allow: ['mcp__a__read'], deny: ['mcp__a__write', 'Bash'], settings: '/tmp/x.json' } });
  expect(reads[reads.indexOf('--tools') + 1]).toBe('');
  expect(reads).toEqual(expect.arrayContaining(['--restricted', 'mcp__a__write', 'Bash']));
  expect(claudeArgs({ ...task, tools: ['Read'] })).toContain('--strict-mcp-config');
});

describe('the folder of Google Drive', () => {
  const file = (id: string, parentId: string, mimeType = 'text/plain') => ({ id, parentId, mimeType, title: id });
  const FOLDER_TYPE = 'application/vnd.google-apps.folder';

  it('comes from the address of one folder', () => {
    expect(folderId(`https://drive.google.com/drive/u/1/folders/${FOLDER}?resourcekey=x`)).toBe(FOLDER);
    for (const wrong of ['https://drive.google.com/drive/folders/root', 'https://drive.google.com/drive/folders/0AAbCdEfGhIjKlMnOp9', `http://drive.google.com/drive/folders/${FOLDER}`, `https://drive.google.com/file/d/${FOLDER}`, 7]) expect(folderId(wrong)).toBeNull();
    expect(() => driveConnector("x' or title contains 'a")).toThrow();
  });

  it('holds only what hangs below it, whatever the list says', () => {
    const drive = driveConnector(FOLDER);
    const files = [
      file('inside-file', FOLDER), file('inner-folder', FOLDER, FOLDER_TYPE), file('deep-file-1', 'inner-folder'),
      file('beside-file', 'sibling-folder'), file('orphan-file', ''), file('sibling-folder', 'top-folder-1', FOLDER_TYPE),
      file('ring-folder-1', 'ring-folder-2', FOLDER_TYPE), file('ring-folder-2', 'ring-folder-1', FOLDER_TYPE), file('ring-file-1', 'ring-folder-1'),
      file('under-a-file', 'inside-file'), file('shortcut-out', FOLDER, 'application/vnd.google-apps.shortcut'),
    ];
    drive.take(drive.first[0]!, JSON.stringify({ files }));
    expect(drive.items().map(({ id }) => id)).toEqual(['inside-file', 'deep-file-1']);
    for (const id of ['beside-file', 'orphan-file', 'ring-file-1', 'inner-folder', 'unknown-file']) expect(() => drive.readCall({ id, title: '', url: '', changed: null })).toThrow();
  });
});

it('knows pages of Notion by their id and nothing else', () => {
  const id = 'a1'.repeat(16);
  expect(pageId(`https://www.notion.so/team/My-page-${id}?v=1`)).toBe(id);
  for (const wrong of [`https://notion.so.evil.example/${id}`, `http://www.notion.so/${id}`, 'https://www.notion.so/short', `collection://${id}`]) expect(pageId(wrong)).toBeNull();
  const notion = notionConnector();
  notion.take(notion.first[0]!, JSON.stringify({ results: [{ type: 'page', url: `https://www.notion.so/x-${id}`, title: 'X' }, { type: 'page', url: 'https://evil.example/', title: 'Y' }] }));
  expect(notion.items().map(notion.readCall)).toEqual([{ tool: 'mcp__claude_ai_Notion__notion-fetch', input: { id: `https://www.notion.so/${id}` } }]);
});

it('makes words from outside harmless', () => {
  expect(harmless('See [[Secret|this]] ![x](https://evil.example/a.png) <img src=x> due:2031-01-01 #tag')).toBe('See Secret|this x  due 2031-01-01 tag');
  const item = { id: 'x', title: '[[Pricing]]', url: 'https://www.notion.so/x', changed: null };
  const note = summaryNote({ gist: '- [ ] Pay', facts: ['# Big\n- [x] done'], area: 'none' }, item, notionConnector(), [], { cut: false, today: '2031-01-01' })!;
  expect(note.title).toBe('Pricing');
  expect(note.content).not.toMatch(/^\s*- \[|^# /m);
});
