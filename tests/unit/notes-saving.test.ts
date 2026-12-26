import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiFailure } from '../../client/lib/api.ts';
import { Saver, type Draft, type SaveStatus } from '../../client/features/notes/saving.ts';

/** A file on disk and an editor, both as plain text. */
function desk(content = 'one\ntwo\nthree') {
  const disk = { content: content as string | null, rev: 1 };
  const editor = { text: content.replace(/\r\n/g, '\n') };
  const log: SaveStatus['kind'][] = [];
  const kept: { draft: Draft | null } = { draft: null };
  let trouble: ApiFailure | null = null;
  let merges = 0;
  const saver = new Saver({ content, rev: 'r1' }, {
    read: () => editor.text,
    show: (text) => (editor.text = text),
    save: async (next, baseRev) => {
      if (trouble) throw trouble;
      if (disk.content === null && baseRev !== null) throw new ApiFailure(404, 'not_found', 'gone');
      if (baseRev !== null && baseRev !== `r${disk.rev}`) throw new ApiFailure(409, 'changed', 'changed', { content: disk.content, rev: `r${disk.rev}` });
      disk.content = next;
      return { rev: `r${++disk.rev}` };
    },
    load: async () => ({ content: disk.content!, rev: `r${disk.rev}` }),
    keep: (draft) => (kept.draft = draft),
    onStatus: ({ kind }) => log.push(kind),
    onMerge: () => merges++,
  });
  return {
    saver,
    disk,
    editor,
    log,
    kept,
    get merges() {
      return merges;
    },
    type: (text: string) => {
      editor.text = text;
      saver.changed();
    },
    /** Another app writes the file. */
    elsewhere: (text: string) => {
      disk.content = text;
      disk.rev++;
    },
    fail: (failure: ApiFailure | null) => (trouble = failure),
  };
}

const offline = new ApiFailure(0, 'offline', 'Atlas is not running.');

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('saving while typing', () => {
  it('waits for a pause and then saves once', async () => {
    const d = desk();
    d.type('a');
    await vi.advanceTimersByTimeAsync(400);
    d.type('ab');
    await vi.advanceTimersByTimeAsync(400);
    expect(d.disk.content).toBe('one\ntwo\nthree');
    await vi.advanceTimersByTimeAsync(300);
    expect(d.disk.content).toBe('ab');
    expect(d.log).toEqual(['changed', 'saving', 'saved']);
    expect(d.disk.rev).toBe(2);
  });

  it('writes nothing when the text is back to what it was', async () => {
    const d = desk('same');
    d.type('other');
    d.type('same');
    await vi.runAllTimersAsync();
    expect(d.disk.rev).toBe(1);
    expect(d.saver.status.kind).toBe('saved');
  });

  it('does not rewrite a file only because of its line endings', async () => {
    const d = desk('a\r\nb');
    await d.saver.save();
    expect(d.disk.rev).toBe(1);
  });

  it('saves text that was typed while an earlier save was running', async () => {
    const d = desk();
    d.type('first');
    const saving = d.saver.save();
    await Promise.resolve();
    d.type('first and more');
    await saving;
    expect(d.saver.status.kind).toBe('changed');
    await vi.runAllTimersAsync();
    expect(d.disk.content).toBe('first and more');
    expect(d.saver.status.kind).toBe('saved');
  });
});

describe('when saving fails', () => {
  it('says why, keeps the text and saves it once that works again', async () => {
    const d = desk();
    d.fail(offline);
    d.type('precious');
    await vi.runAllTimersAsync();
    expect(d.saver.status).toEqual({ kind: 'failed', reason: 'Atlas is not running.' });
    expect(d.kept.draft).toMatchObject({ content: 'precious', base: { content: 'one\ntwo\nthree', rev: 'r1' } });
    await expect(d.saver.save()).rejects.toBe(offline);

    d.fail(null);
    await d.saver.save();
    expect(d.disk.content).toBe('precious');
    expect(d.kept.draft).toBeNull();
    expect(d.saver.status.kind).toBe('saved');
  });

  it('keeps the message calm while someone types on', async () => {
    const d = desk();
    d.fail(offline);
    d.type('a');
    await vi.runAllTimersAsync();
    const before = d.log.length;
    d.type('ab');
    await vi.runAllTimersAsync();
    expect(d.log.slice(before)).toEqual(['failed']);
    expect(d.kept.draft?.content).toBe('ab');
  });

  it('keeps a draft before the page goes away', () => {
    const d = desk();
    d.saver.leave();
    expect(d.kept.draft).toBeNull();
    d.type('late words');
    d.saver.leave();
    expect(d.kept.draft?.content).toBe('late words');
  });
});

describe('when the file changes somewhere else', () => {
  it('takes over the new text when nobody typed', async () => {
    const d = desk();
    d.elsewhere('one\ntwo\nthree\nfour');
    await d.saver.refresh();
    expect(d.editor.text).toBe('one\ntwo\nthree\nfour');
    expect(d.saver.status.kind).toBe('saved');
    expect(d.merges).toBe(0);
    d.type('mine');
    await vi.runAllTimersAsync();
    expect(d.disk.content).toBe('mine');
  });

  it('puts changes in different lines together, found while saving', async () => {
    const d = desk();
    d.type('ONE\ntwo\nthree');
    d.elsewhere('one\ntwo\nTHREE');
    await vi.runAllTimersAsync();
    expect(d.editor.text).toBe('ONE\ntwo\nTHREE');
    expect(d.disk.content).toBe('ONE\ntwo\nTHREE');
    expect(d.merges).toBe(1);
    expect(d.saver.status.kind).toBe('saved');
  });

  it('puts changes together, found before saving', async () => {
    const d = desk();
    d.type('ONE\ntwo\nthree');
    d.elsewhere('one\ntwo\nTHREE');
    await d.saver.refresh();
    expect(d.editor.text).toBe('ONE\ntwo\nTHREE');
    await vi.runAllTimersAsync();
    expect(d.disk.content).toBe('ONE\ntwo\nTHREE');
  });

  it('never writes over a conflict before someone decides', async () => {
    const d = desk();
    d.type('one\nmine\nthree');
    d.elsewhere('one\ntheirs\nthree');
    await vi.runAllTimersAsync();
    expect(d.saver.status).toEqual({ kind: 'conflict', mine: 'one\nmine\nthree', theirs: { content: 'one\ntheirs\nthree', rev: 'r2' } });
    expect(d.disk.content).toBe('one\ntheirs\nthree');
    expect(d.kept.draft?.content).toBe('one\nmine\nthree');
    await expect(d.saver.save()).rejects.toThrow('two versions');
    expect(d.disk.content).toBe('one\ntheirs\nthree');
  });

  it.each([
    ['mine', 'one\nmine\nthree'],
    ['theirs', 'one\ntheirs\nthree'],
  ] as const)('can keep %s', async (choice, result) => {
    const d = desk();
    d.type('one\nmine\nthree');
    d.elsewhere('one\ntheirs\nthree');
    await vi.runAllTimersAsync();
    await d.saver.decide(choice);
    expect([d.editor.text, d.disk.content]).toEqual([result, result]);
    expect(d.saver.status.kind).toBe('saved');
    expect(d.kept.draft).toBeNull();
  });

  it('asks again when the other version changes once more during a conflict', async () => {
    const d = desk();
    d.type('one\nmine\nthree');
    d.elsewhere('one\ntheirs\nthree');
    await vi.runAllTimersAsync();
    d.elsewhere('one\nlatest\nthree');
    await expect(d.saver.decide('mine')).rejects.toThrow('two versions');
    expect(d.saver.status).toMatchObject({ kind: 'conflict', theirs: { content: 'one\nlatest\nthree' } });
    expect(d.disk.content).toBe('one\nlatest\nthree');
  });

  it('keeps the text when the file is deleted, and writes it again only when asked', async () => {
    const d = desk();
    d.type('still here');
    d.disk.content = null;
    await vi.runAllTimersAsync();
    expect(d.saver.status.kind).toBe('gone');
    d.type('still here, and more');
    await vi.runAllTimersAsync();
    expect(d.disk.content).toBeNull();
    expect(d.kept.draft?.content).toBe('still here, and more');
    await d.saver.decide('mine');
    expect(d.disk.content).toBe('still here, and more');
    expect(d.saver.status.kind).toBe('saved');
  });
});

describe('text from last time', () => {
  const base = { content: 'one\ntwo\nthree', rev: 'r0' };

  it('comes back when the file is still the same', async () => {
    const d = desk();
    expect(d.saver.restore({ content: 'one\nlost words\nthree', base, at: 0 })).toBe(true);
    expect(d.editor.text).toBe('one\nlost words\nthree');
    await vi.runAllTimersAsync();
    expect(d.disk.content).toBe('one\nlost words\nthree');
  });

  it('is put together with what changed since', () => {
    const d = desk('one\ntwo\nthree\nfour');
    d.saver.restore({ content: 'ONE\ntwo\nthree', base, at: 0 });
    expect(d.editor.text).toBe('ONE\ntwo\nthree\nfour');
  });

  it('asks when both changed the same line', () => {
    const d = desk('one\nnew\nthree');
    d.saver.restore({ content: 'one\nlost\nthree', base, at: 0 });
    expect(d.saver.status).toMatchObject({ kind: 'conflict', mine: 'one\nlost\nthree', theirs: { content: 'one\nnew\nthree' } });
  });

  it('is forgotten when it did reach the disk after all', () => {
    const d = desk();
    d.kept.draft = { content: 'one\ntwo\nthree', base, at: 0 };
    expect(d.saver.restore(d.kept.draft)).toBe(false);
    expect(d.kept.draft).toBeNull();
  });
});
