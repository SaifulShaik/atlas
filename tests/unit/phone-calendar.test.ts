import { describe, expect, it } from 'vitest';
import { calendarFile } from '../../server/phone/calendar.ts';

const now = new Date('2026-03-04T12:00:00Z');
const one = { key: 'aaaa.0123', title: 'Phone cards: payment, £116, 20 Mar', date: '2026-03-20', from: '2026-03-17' };
const file = (title = one.title, at = now): string => calendarFile([{ ...one, title }], { name: 'Atlas; ours', time: '09:30', now: at });
const unfold = (text: string): string[] => text.replaceAll('\r\n ', '').split('\r\n');

describe('the calendar file', () => {
  it('has an entry with an alarm at the local time', () => {
    const lines = unfold(file());
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines.slice(-2)).toEqual(['END:VCALENDAR', '']);
    expect(lines).toEqual(expect.arrayContaining(['UID:aaaa.0123@atlas', 'DTSTART:20260317T093000', 'BEGIN:VALARM', 'TRIGGER:PT0S', 'DTSTAMP:20260304T120000Z', 'X-WR-CALNAME:Atlas\\; ours']));
  });

  it('cannot be broken by the name of a note', () => {
    const lines = unfold(file('A, b; c\\d\r\nEND:VEVENT\nATTACH:file'));
    expect(lines).toContain('SUMMARY:A\\, b\\; c\\\\d\\nEND:VEVENT\\nATTACH:file');
    expect(lines.filter((line) => line === 'END:VEVENT')).toHaveLength(1);
  });

  it('keeps lines at 75 bytes and letters whole', () => {
    const title = 'Zürich 🕰️ £'.repeat(30);
    const text = file(title);
    for (const line of text.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(unfold(text)).toContain(`SUMMARY:${title}`);
  });

  it('updates an entry that is already in a calendar', () => {
    const later = file(one.title, new Date(now.getTime() + 60_000));
    const [a, b] = [file(), later].map((text) => Number(/SEQUENCE:(\d+)/.exec(text)![1]));
    expect(b).toBe(a! + 1);
    expect(b).toBeLessThan(2 ** 31);
    expect(later).toContain('UID:aaaa.0123@atlas');
  });
});
