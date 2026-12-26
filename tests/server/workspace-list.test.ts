import os from 'node:os';
import nodePath from 'node:path';
import { describe, expect, it } from 'vitest';
import { idOf, readSaved } from '../../server/workspaces/list.ts';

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
