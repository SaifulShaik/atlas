import { describe, expect, it } from 'vitest';
import { areaKey, buildTree, canMoveTo, MORE, rowByLetters, trailTo, visibleRows, type Sort } from '../../client/features/explorer/tree.ts';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { parseNote } from '../../shared/parse.ts';
import type { NoteMeta, Settings } from '../../shared/types.ts';
import { DEFAULT_SETTINGS } from '../../server/settings.ts';

const settings: Settings = { ...DEFAULT_SETTINGS, areas: DEFAULT_AREAS.slice(3, 5) };

/** Notes in the given order, each one edited later than the one before. */
const notesOf = (...paths: string[]): Map<string, NoteMeta> =>
  new Map(paths.map((path, i) => [path, parseNote({ path, content: '', created: 0, modified: i, rev: '', areas: settings.areas })]));

const tree = (paths: string[], folders: string[] = [], sort: Sort = 'name') => buildTree(notesOf(...paths), folders, settings, sort);
const keys = (nodes: ReturnType<typeof tree>): string[] => nodes.map((node) => node.id);

describe('the order of the tree', () => {
  it('puts areas first, then the inbox, daily notes and other folders, and templates last', () => {
    const nodes = tree(['Zoo/A.md', 'Archive/B.md', 'Daily/2026-01-02.md', 'Templates/Call.md', 'Loose.md', 'Inbox/C.md', 'Sales/D.md'], ['Files']);
    expect(keys(nodes)).toEqual([areaKey('marketing'), areaKey('sales'), 'Inbox', 'Daily', 'Archive', 'Zoo', 'Loose.md', MORE]);
    expect(keys(nodes.at(-1)!.children)).toEqual(['Templates', 'Files']);
  });

  it('shows areas and the inbox before their folders exist, and no empty "More"', () => {
    expect(keys(tree([]))).toEqual([areaKey('marketing'), areaKey('sales'), 'Inbox']);
  });

  it('sorts folders before notes, numbers by value and case not at all', () => {
    const [, sales] = tree(['Sales/note 10.md', 'Sales/Note 9.md', 'Sales/alpha.md', 'Sales/Old/X.md', 'Sales/deals/Y.md']);
    expect(sales!.children.map((node) => node.name)).toEqual(['deals', 'Old', 'alpha', 'Note 9', 'note 10']);
    expect(sales!.count).toBe(5);
  });

  it('can put the last edited notes first, and always reads daily notes from today back', () => {
    const paths = ['Sales/A.md', 'Sales/B.md', 'Daily/2026-01-02.md', 'Daily/2026-01-03.md', 'Daily/2026-01-01.md'];
    expect(keys(tree(paths, [], 'edited')[1]!.children)).toEqual(['Sales/B.md', 'Sales/A.md']);
    expect(tree(paths)[3]!.children.map((node) => node.name)).toEqual(['2026-01-03', '2026-01-02', '2026-01-01']);
  });

  it('knows an area whatever the case of its folder', () => {
    const [, sales] = tree(['sales/A.md']);
    expect(sales).toMatchObject({ name: 'Sales', path: 'sales', count: 1 });
  });
});

describe('the lines on screen', () => {
  const nodes = tree(['Sales/Deals/Acme.md', 'Sales/Script.md']);

  it('shows only what is open, with level and position', () => {
    expect(visibleRows(nodes, new Set()).map((row) => row.key)).toEqual([areaKey('marketing'), areaKey('sales'), 'Inbox']);
    const rows = visibleRows(nodes, new Set([areaKey('sales'), 'Sales/Deals']));
    expect(rows.find((row) => row.key === 'Sales/Deals/Acme.md')).toMatchObject({ level: 3, parent: 2, position: 1, siblings: 1, open: null });
    expect(rows.find((row) => row.key === 'Sales/Script.md')).toMatchObject({ level: 2, parent: 1, position: 2, siblings: 2 });
  });

  it('gives an open, empty folder a line that says so, or the field for a new name', () => {
    const open = new Set([areaKey('marketing')]);
    expect(visibleRows(nodes, open)[1]).toMatchObject({ kind: 'empty', level: 2, parent: 0 });
    expect(visibleRows(nodes, open, areaKey('marketing'))[1]).toMatchObject({ kind: 'new', level: 2 });
  });

  it('finds the way to a note', () => {
    expect(keys(trailTo(nodes, 'Sales/Deals/Acme.md')!)).toEqual([areaKey('sales'), 'Sales/Deals', 'Sales/Deals/Acme.md']);
    expect(trailTo(nodes, 'Gone.md')).toBeNull();
  });

  it('goes to names by their first letters', () => {
    const rows = visibleRows(nodes, new Set([areaKey('sales')]));
    expect(rowByLetters(rows, 1, 's')?.key).toBe('Sales/Script.md');
    expect(rowByLetters(rows, 3, 's')?.key).toBe(areaKey('sales'));
    expect(rowByLetters(rows, 3, 'sc')?.key).toBe('Sales/Script.md');
    expect(rowByLetters(rows, 0, 'x')).toBeUndefined();
  });
});

it('knows where something can move', () => {
  const [, sales, inbox] = tree(['Sales/Deals/Acme.md', 'Inbox/A.md']);
  const deals = sales!.children[0]!;
  expect(canMoveTo(deals.children[0]!, 'Sales')).toBe(true);
  expect(canMoveTo(deals.children[0]!, 'Sales/Deals')).toBe(false);
  expect(canMoveTo(deals, 'Sales/Deals/Old')).toBe(false);
  expect(canMoveTo(deals, 'Marketing')).toBe(true);
  expect(canMoveTo(sales!, 'Marketing')).toBe(false);
  expect(canMoveTo(inbox!, 'Sales')).toBe(false);
});
