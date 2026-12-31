import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { readStep, type Step } from '../../shared/routines.ts';
import { core, takeTime, understand, type Known } from '../../shared/talk/fast.ts';

const today = '2026-12-28'; // a Monday
const step = (raw: string, line: number): Step => ({ ...readStep(raw), raw, line, path: 'Daily/Routines/Day.md', kind: 'step' });
const steps = ['06:10 Run outside (15 min)', '06:40 Cold shower', 'Creatine', 'Vitamin D', 'Read (50 pages)'].map(step);
const NOTES = ['Pricing', 'Bread and butter', 'Trip to Lisbon'];
const known: Known = {
  today,
  areas: [{ id: 'health', name: 'Health' }],
  steps,
  noteNamed: (words) => {
    const title = NOTES.find((note) => note.toLowerCase() === words.toLowerCase());
    return title ? { title, path: `${title}.md` } : null;
  },
};
const say = (text: string) => understand(text, known);
const opens = (text: string) => say(text)?.map((command) => command.do === 'open' && command.target);
const calendar = (mode: string | null, day: string | null) => ({ kind: 'calendar', mode, day });

describe('what clear sentences ask for', () => {
  it('leaves out the name and the politeness', () => {
    expect(core('Hey Atlas, could you please open my calendar for me, please?')).toBe('open my calendar');
    expect(core('Atlas.')).toBe('');
    for (const heard of ['Hey, Atllas,', 'Hey at last', 'hey antlers', 'Hey Adlas.', 'Atlas,']) expect(core(`${heard} open my calendar`), heard).toBe('open my calendar');
    expect(core('At last we signed')).toBe('At last we signed');
  });

  it('opens views, days, areas and notes', () => {
    expect(opens('Open my calendar.')).toEqual([calendar(null, null)]);
    expect(opens('show me tomorrow’s calendar')).toEqual([calendar('day', '2026-12-29')]);
    expect(opens('pull up the calendar for next Friday')).toEqual([calendar('day', '2027-01-08')]);
    expect(opens('go to my routine')).toEqual([calendar('routine', null)]);
    expect(opens('open my week')).toEqual([calendar('week', null)]);
    expect(opens('take me to the brain')).toEqual([{ kind: 'view', view: 'brain' }]);
    expect(opens('open health')).toEqual([{ kind: 'area', id: 'health', name: 'Health' }]);
    expect(opens('open the pricing note')).toEqual([{ kind: 'note', title: 'Pricing', path: 'Pricing.md' }]);
    expect(opens("open today's note")).toEqual([{ kind: 'daily', day: today }]);
  });

  it('does several things in one sentence', () => {
    expect(opens('Hey Atlas, open up my calendar and meeting notes for today.')).toEqual([calendar('day', today), { kind: 'meetings', day: today }]);
    expect(opens('open bread and butter')).toEqual([{ kind: 'note', title: 'Bread and butter', path: 'Bread and butter.md' }]);
    expect(say("What's next? And open Pricing.")?.map((command) => command.do)).toEqual(['next', 'open']);
    expect(say('remind me to call Ana tomorrow and open my calendar')?.map((command) => command.do)).toEqual(['task', 'open']);
  });

  it('answers questions about the day', () => {
    for (const text of ["what's next", 'What do I have next?', "What's up next?"]) expect(say(text), text).toEqual([{ do: 'next' }]);
    for (const text of ["What's on tomorrow?", 'what do I have on tomorrow', "what's on my calendar for tomorrow", "What's tomorrow's schedule?", 'how does my day look tomorrow']) expect(say(text), text).toEqual([{ do: 'day', day: '2026-12-29' }]);
    for (const text of ['Good morning, Atlas.', 'Start my day', "Let's start my life", 'Brief me']) expect(say(text), text).toEqual([{ do: 'start' }]);
    for (const text of ['Can I skip the gym?', 'Should I skip my workout today?', 'Do I have to go to the gym?']) expect(say(text), text).toEqual([{ do: 'skip' }]);
    for (const text of ["What's my day?", "How's my day looking?", "What's my day like today?"]) expect(say(text), text).toEqual([{ do: 'brief' }]);
    expect(say('what do I have to do today')).toEqual([{ do: 'tasks' }]);
  });

  it('begins a check-in', () => {
    expect(say('ask me about my day')).toEqual([{ do: 'checkIn', when: null }]);
    expect(say("Let's do the evening check-in")).toEqual([{ do: 'checkIn', when: 'evening' }]);
  });

  it('ticks steps by their names', () => {
    const names = (text: string) => say(text)?.flatMap((command) => (command.do === 'tick' ? command.steps.map(({ name }) => name) : [command.do]));
    expect(names('I did my run')).toEqual(['Run outside']);
    expect(names('Tick off cold shower')).toEqual(['Cold shower']);
    expect(names('I took creatine and vitamin D this morning')).toEqual(['Creatine', 'Vitamin D']);
    expect(names('mark read as done')).toEqual(['Read']);
    expect(names('I did my taxes')).toBeUndefined();
  });

  it('adds tasks and events', () => {
    expect(say('Remind me to call Ana on Friday.')).toEqual([{ do: 'task', text: 'Call Ana', due: '2027-01-01' }]);
    expect(say('add milk to my to-do list')).toEqual([{ do: 'task', text: 'Milk', due: null }]);
    const event = (title: string, day: string, start: number | null, length: number | null = null, meeting = false) => [{ do: 'event', event: { title, day, start, length, meeting } }];
    expect(say('Remind me to call Anna on Friday at 3 p.m. about the lease.')).toEqual(event('Call Anna about the lease', '2027-01-01', 900));
    expect(say('Add dentist to my calendar on Friday at 3')).toEqual(event('Dentist', '2027-01-01', 900));
    expect(say('schedule a meeting with Ana tomorrow at 10 am for an hour')).toEqual(event('Meeting with Ana', '2026-12-29', 600, 60, true));
    expect(say('add an event called Lunch tomorrow from 12:30 to 13:15')).toEqual(event('Lunch', '2026-12-29', 750, 45));
  });

  it('knows how to stop and to go back', () => {
    for (const text of ['stop', "that's all, thanks", 'Never mind.', 'Thank you!', 'Goodbye']) expect(say(text), text).toEqual([{ do: 'stop' }]);
    for (const text of ['undo that', 'Take that back.', 'no, delete that']) expect(say(text), text).toEqual([{ do: 'undo' }]);
  });

  it('leaves everything else to Claude, as a whole', () => {
    for (const text of ['', 'I feel tired today', 'open the thing we talked about', 'open my calendar and tell me what Ana thinks', 'delete all my notes', 'What did I decide about pricing?', 'what day is the exam', 'add a bit of colour to my life', `remind me to ${'really '.repeat(30)}rest`]) expect(say(text), text).toBeNull();
  });
});

it('takes times out of a sentence', () => {
  expect(takeTime('call at noon')).toEqual({ rest: 'call', start: 720, length: null });
  expect(takeTime('gym at 7:30 for 45 minutes')).toEqual({ rest: 'gym', start: 450, length: 45 });
  expect(takeTime('buy 2 pears')).toEqual({ rest: 'buy 2 pears', start: null, length: null });
});

it('understands every example in the guide', async () => {
  const guide = await readFile(new URL('../../docs/guide.md', import.meta.url), 'utf8');
  const part = guide.slice(guide.indexOf('**Clear words work at once**'), guide.indexOf('They are in English for now.'));
  // Some of them only the Mac app can do, and it knows which apps there are.
  const [everywhere = '', onMac = ''] = part.split('**In the Mac app also:**');
  const examplesIn = (text: string): string[] => [...text.matchAll(/"([^"]+)"/g)].map((found) => found[1]!);
  expect(examplesIn(everywhere).length).toBeGreaterThan(12);
  expect(examplesIn(onMac).length).toBeGreaterThan(5);
  for (const words of examplesIn(everywhere)) expect(understand(words, known), words).not.toBeNull();
  for (const words of examplesIn(onMac)) expect(understand(words, { ...known, apps: ['Notes'] }), words).not.toBeNull();
});
