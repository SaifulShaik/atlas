import { describe, expect, it } from 'vitest';
import { addressOf, judgeMail } from '../../server/talk/mail.ts';

const school = { name: 'school', address: 'ana@uni.example', at: 'gmail' as const };
const work = { name: 'work', address: 'ana@firm.example', at: 'outlook' as const };
const can = (tool: string, input: Record<string, unknown>, account: typeof school | typeof work = school): boolean => judgeMail(`mcp__claude-in-chrome__${tool}`, input, account).ok;

describe('a job in a mailbox', () => {
  it('opens and searches the one that was named', () => {
    expect(can('navigate', { url: addressOf(school) })).toBe(true);
    expect(can('navigate', { url: 'https://mail.google.com/mail/u/ana@uni.example/#search/receipt+newer_than%3A1m' })).toBe(true);
    expect(can('navigate', { url: addressOf(work) }, work)).toBe(true);
    expect(can('computer', { action: 'left_click', coordinate: [1, 2] })).toBe(true);
    expect(can('get_page_text', {})).toBe(true);
    expect(can('browser_batch', { actions: [{ name: 'navigate', input: { url: addressOf(school) } }, { name: 'get_page_text', input: {} }] })).toBe(true);
  });

  it('stays out of every other one, and of every other site', () => {
    for (const url of ['https://mail.google.com/mail/u/0/', 'https://mail.google.com/mail/', 'https://mail.google.com/mail/u/ben@uni.example/', 'https://example.com/', 'http://mail.google.com/mail/u/ana@uni.example/', 'https://mail.google.com.example.com/mail/u/ana@uni.example/', 'https://outlook.office.com/mail/', 'javascript:alert(1)', 'file:///etc/hosts'])
      expect(can('navigate', { url }), url).toBe(false);
  });

  it('cannot write, press, run or send anything', () => {
    expect(can('computer', { action: 'type', text: 'Hello' })).toBe(false);
    expect(can('computer', { action: 'key', text: 'Enter' })).toBe(false);
    expect(can('computer', { action: 'left_click', modifiers: 'cmd' })).toBe(false);
    expect(can('form_input', { ref: 'a', value: 'b' })).toBe(false);
    expect(can('javascript_tool', { text: '1' })).toBe(false);
    expect(can('navigate', { url: 'https://mail.google.com/mail/u/ana@uni.example/?view=cm&to=x@example.com&body=hi' })).toBe(false);
    expect(can('navigate', { url: 'https://mail.google.com/mail/u/ana@uni.example/#inbox?compose=new' })).toBe(false);
    expect(can('browser_batch', { actions: [{ name: 'get_page_text', input: {} }, { name: 'computer', input: { action: 'type', text: 'x' } }] })).toBe(false);
    expect(can('browser_batch', { actions: [] })).toBe(false);
    expect(judgeMail('Bash', { command: 'ls' }, school).ok).toBe(false);
  });
});
