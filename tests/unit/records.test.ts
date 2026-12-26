import { describe, expect, it } from 'vitest';
import { changeProps, countOf, dayOf, flagOf, readDate, textOf } from '../../shared/records.ts';

describe('reading properties written by hand', () => {
  it('finds a name however it is spelled', () => {
    for (const name of ['cancel by', 'Cancel-By', 'cancel_by', 'cancelBy']) expect(dayOf({ [name]: '2026-03-04' }, 'cancel by'), name).toBe('2026-03-04');
  });

  it('takes nothing from nonsense', () => {
    for (const value of [null, undefined, '', {}, [], [{}], true]) expect(textOf({ a: value }, 'a')).toBeNull();
    for (const value of ['soon', -3, {}, null]) expect(countOf({ a: value }, 'a')).toBeNull();
    expect(countOf({ a: '14 days' }, 'a')).toBe(14);
    expect(flagOf({ a: 'yes' }, 'a')).toBe(true);
    expect(flagOf({ a: 'maybe' }, 'a')).toBe(false);
  });

  it('reads days with a year, and only real ones', () => {
    expect(['2026-3-4', '2026/03/04', '4 March 2026', 'March 4, 2026', '2026-03-04T10:00'].map(readDate)).toEqual(Array(5).fill('2026-03-04'));
    expect(['4 March', '03/04/2026', '2026-02-30', 'never', '2026'].map(readDate)).toEqual(Array(5).fill(null));
  });
});

describe('changing properties', () => {
  const note = '---\ntype: subscription\nCancel-by: 2026-03-04 # ask Ana\nodd: [a, b]\n---\nWords stay.\n';

  it('keeps everything else as it was written', () => {
    expect(changeProps(note, { 'cancel by': '2026-04-04', odd: undefined })).toBe(note.replace('2026-03-04', '2026-04-04'));
    expect(changeProps(note, { odd: null, missing: null })).toBe(note.replace('odd: [a, b]\n', ''));
  });

  it('starts a block where there is none', () => {
    expect(changeProps('Words.\n', { status: 'open', severity: 2 })).toBe('---\nstatus: open\nseverity: 2\n---\nWords.\n');
    expect(changeProps('Words.\n', { status: null })).toBe('Words.\n');
    expect(changeProps('---\n---\nWords.\n', { status: 'open' })).toContain('status: open\n---\nWords.\n');
  });

  it('keeps the line breaks of Windows', () => {
    expect(changeProps('---\r\na: 1\r\n---\r\nWords.\r\n', { a: 2 })).toBe('---\r\na: 2\r\n---\r\nWords.\r\n');
  });

  it('does not touch a note it cannot read', () => {
    expect(() => changeProps('---\na: [1\n---\nWords', { status: 'open' })).toThrow('cannot be read');
  });
});
