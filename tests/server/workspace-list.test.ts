import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { idOf, readSaved, WorkspaceList } from '../../server/workspaces/list.ts';

const folder = nodePath.join(os.tmpdir(), 'Kitewright');
const entry = { id: idOf(folder), name: 'Kitewright', kind: 'business', folder };

describe('reading the list', () => {
  it('takes what is right', () => {
    expect(readSaved({ first: entry.id, last: null, workspaces: [entry] })).toEqual({ whole: true, saved: { first: entry.id, last: null, workspaces: [entry] } });
  });

  it.each([null, 7, 'x', [], {}, { workspaces: {} }, { workspaces: 'all' }])('makes an empty list of %j', (input) => {
    expect(readSaved(input)).toEqual({ whole: false, saved: { first: null, last: null, workspaces: [] } });
  });

  it('leaves out entries that point at odd places or are not entries', () => {
    const root = nodePath.parse(folder).root;
    const odd = [root, '', 'Atlas', '../up', '~/Atlas', `${folder}/../..`, `${folder}/`, `${folder}\0`, 5, null, `${root}${'a'.repeat(1001)}`].map((place) => ({ ...entry, folder: place }));
    const { saved, whole } = readSaved({ workspaces: [...odd, null, 'x', { ...entry, kind: 'secret' }, { ...entry, name: ' ' }, entry, entry] });
    expect(saved.workspaces).toEqual([entry]);
    expect(whole).toBe(false);
  });

  it('works the id out by itself, so no entry can pass for another one', () => {
    const other = `${folder} two`;
    const { workspaces } = readSaved({ workspaces: [entry, { ...entry, folder: other }] }).saved;
    expect(workspaces.map(({ id }) => id)).toEqual([idOf(folder), idOf(other)]);
  });
});

describe('the list on disk', () => {
  let dir: string;
  beforeEach(async () => void (dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-list-'))));
  afterEach(() => fs.rm(dir, { recursive: true }));
  const file = (): string => nodePath.join(dir, 'workspaces.json');
  const add = (list: WorkspaceList, name: string): Promise<void> =>
    list.change(({ workspaces }) => ({ workspaces: [...workspaces, { id: idOf(`${folder} ${name}`), name, kind: 'personal', folder: `${folder} ${name}` }] }));

  it('is empty at first and writes nothing until something changes', async () => {
    expect((await WorkspaceList.open(nodePath.join(dir, 'new'))).all).toEqual([]);
    expect(await fs.readdir(dir)).toEqual([]);
  });

  it('keeps what is added, for this account only', async () => {
    const list = await WorkspaceList.open(dir);
    await Promise.all([add(list, 'A'), add(list, 'B')]);
    expect((await WorkspaceList.open(dir)).all.map(({ name }) => name)).toEqual(['A', 'B']);
    expect(await fs.readdir(dir)).toEqual(['workspaces.json']);
    if (process.platform !== 'win32') expect((await fs.stat(file())).mode & 0o777).toBe(0o600);
  });

  it('keeps what another Atlas added meanwhile', async () => {
    const [one, two] = [await WorkspaceList.open(dir), await WorkspaceList.open(dir)];
    await add(one, 'A');
    await add(two, 'B');
    await one.refresh();
    expect(one.all.map(({ name }) => name)).toEqual(['A', 'B']);
  });

  it('opens without a list it cannot read, and does not write over it', async () => {
    await fs.mkdir(file());
    const list = await WorkspaceList.open(dir);
    expect(list.all).toEqual([]);
    await expect(add(list, 'A')).rejects.toThrow();
    expect((await fs.stat(file())).isDirectory()).toBe(true);
  });

  it.each(['{"workspaces": [', 'null', '', '[1]'])('puts a broken list aside before it writes a new one: %j', async (text) => {
    await fs.writeFile(file(), text);
    const list = await WorkspaceList.open(dir);
    expect(list.all).toEqual([]);
    expect(await fs.readFile(file(), 'utf8')).toBe(text);
    await add(list, 'A');
    const aside = (await fs.readdir(dir)).find((name) => name.includes('broken'))!;
    expect(await fs.readFile(nodePath.join(dir, aside), 'utf8')).toBe(text);
    expect((await WorkspaceList.open(dir)).all).toHaveLength(1);
  });
});
