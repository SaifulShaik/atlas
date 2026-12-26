import { describe, expect, it } from 'vitest';
import { isOlder, readManifest } from '../../server/plugins/manifest.ts';

const good = { id: 'board', name: 'Board', version: '1.0.0', description: 'Tasks in columns.', author: 'Ana', may: ['write'], atlas: '0.1.0' };
const read = (change: object, folder = 'board') => readManifest(JSON.stringify({ ...good, ...change }), folder, '0.1.0');

describe('manifest.json', () => {
  it('reads a good one, and writing includes reading', () => {
    expect(read({})).toEqual({ name: 'Board', version: '1.0.0', description: 'Tasks in columns.', author: 'Ana', may: ['read', 'write'], problem: null });
    expect(read({ may: undefined, author: undefined })).toMatchObject({ may: [], author: null, problem: null });
  });

  it.each([
    [{ id: 'other' }, 'Make them the same'],
    [{ id: undefined }, 'is missing'],
    [{ name: '  ' }, '"name"'],
    [{ version: '1' }, '"version"'],
    [{ may: ['network'] }, '"may"'],
    [{ may: 'read' }, '"may"'],
    [{ atlas: '9.0.0' }, 'It needs Atlas 9.0.0 or newer. You have 0.1.0.'],
    [{ atlas: 'new' }, '"atlas"'],
  ])('explains %j', (change, words) => {
    expect(read(change).problem).toContain(words);
    expect(read(change).may).toEqual([]);
  });

  it('explains files that are missing or broken', () => {
    expect(readManifest(null, 'board', '0.1.0').problem).toContain('no manifest.json');
    expect(readManifest('{\n "id": "board"\n "name": 1 }', 'board', '0.1.0').problem).toMatch(/not valid JSON.*near line 3/);
    expect(readManifest('[]', 'board', '0.1.0').problem).toContain('curly brackets');
    expect(readManifest(JSON.stringify({ ...good, id: 'My Plugin' }), 'My Plugin', '0.1.0').problem).toContain('lower-case');
  });

  it('takes out characters that make a name look like another one', () => {
    expect(read({ name: 'Bo\u202eard\n by\u200b Atlas' }).name).toBe('Bo ard by Atlas');
  });

  it('compares versions as numbers', () => {
    expect([isOlder('0.9.0', '0.10.0'), isOlder('1.0.0', '1.0.0'), isOlder('2.0.0', '1.9.9')]).toEqual([true, false, false]);
  });
});
