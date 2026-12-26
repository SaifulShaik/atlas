import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import { describe, expect, it } from 'vitest';
import { readBlocks } from '../../client/features/plugins/blocks.ts';
import runtime from '../../client/features/plugins/runtime.js?raw';
import { readManifest } from '../../server/plugins/manifest.ts';
import { PROJECT } from '../../server/project.ts';
import { parseTaskLine } from '../../shared/tasks.ts';

const read = (...path: string[]): Promise<string> => fs.readFile(nodePath.join(PROJECT, ...path), 'utf8');
const run = { $run: 7 };

describe('what a plugin puts on its page', () => {
  it('turns every kind of block into plain data', () => {
    expect(
      readBlocks([
        'Hello',
        { title: 'Notes', rows: [{ title: 'A\u202e', note: 'A.md', line: 3 }] },
        { columns: [{ id: 'a', title: 'A', rows: [] }], move: run },
        { buttons: [{ label: 'Go', run, main: true }, { label: 'Stop', run, main: true }] },
        { field: 'Name', value: 'x', change: run },
      ]),
    ).toEqual([
      { kind: 'text', text: 'Hello' },
      { kind: 'rows', title: 'Notes', empty: '', more: 0, rows: [{ id: '0', title: 'A', detail: '', note: 'A.md', line: 3, run: null }] },
      { kind: 'columns', move: 7, columns: [{ id: 'a', title: 'A', empty: '', more: 0, rows: [] }] },
      { kind: 'buttons', buttons: [{ label: 'Go', run: 7, main: true }, { label: 'Stop', run: 7, main: false }] },
      { kind: 'field', label: 'Name', value: 'x', choices: null, change: 7 },
    ]);
  });

  it('shows the first 200 rows and counts the rest', () => {
    const [block] = readBlocks([{ rows: Array.from({ length: 450 }, (_, i) => ({ title: `Row ${i}` })) }]);
    expect(block).toMatchObject({ more: 250 });
    expect(block).toHaveProperty('rows.length', 200);
  });

  it.each([
    ['Hello', 'must return a list'],
    [[{ html: '<b>x</b>' }], 'Part 1 of the page'],
    [[{ rows: 5 }], '"rows" must be a list'],
    [[{ rows: [null] }], 'number 1 is not an object'],
    [[{ rows: [{ detail: 'x' }] }], 'The title of row 1 is missing'],
    [[{ buttons: [{ label: 'Go' }] }], 'needs a "run" function'],
    [[{ field: 'Name' }], 'needs a "change" function'],
  ])('says what is wrong with %j', (value, words) => {
    expect(() => readBlocks(value)).toThrow(words);
  });
});

describe('the examples', async () => {
  const { version } = JSON.parse(await read('package.json')) as { version: string };
  const names = (await fs.readdir(nodePath.join(PROJECT, 'templates', 'plugins'))).filter((name) => !name.startsWith('.'));

  it.each(names)('%s has a good manifest', async (name) => {
    expect(readManifest(await read('templates', 'plugins', name, 'manifest.json'), name, version)).toMatchObject({ problem: null, author: 'Atlas' });
  });

  it('the board writes lines that Atlas reads as the same task', async () => {
    const { change } = (await import(new URL('../../templates/plugins/board/main.js', import.meta.url).href)) as { change: (line: string, column: string, today: string) => string };
    const line = '  - [ ] Call [[Ana]] due:2026-02-03 priority:high';
    const doing = change(line, 'doing', '2026-02-01');
    expect(doing).toBe(`${line} #doing`);
    const done = change(doing, 'done', '2026-02-01');
    expect(parseTaskLine(done)).toEqual({ done: true, text: 'Call [[Ana]]', due: '2026-02-03', doneOn: '2026-02-01', high: true });
    expect(change(done, 'todo', '2026-02-02')).toBe(line);
    expect(change('1. [X] One ✅ 2026-01-01\r', 'todo', '2026-02-02')).toBe('1. [ ] One\r');
    expect(() => change('Just text', 'done', '2026-02-01')).toThrow('no longer where it was');
  });
});

describe('the guide', () => {
  it('names every call a plugin has, and no other', async () => {
    const guide = await read('docs', 'plugins.md');
    const calls = await read('client', 'features', 'plugins', 'calls.ts');
    const checked = [...calls.matchAll(/^ {4}'?([\w.]+)'?: \{(?:$| (?:needs|run))/gm)].map((match) => match[1]!);
    const used = [...runtime.matchAll(/call\('([\w.]+)'/g)].map((match) => match[1]!);
    expect(used.length).toBeGreaterThan(14);
    expect([...checked].sort()).toEqual([...used].sort());
    for (const name of used) expect(guide, name).toContain(`atlas.${name}(`);
  });
});
