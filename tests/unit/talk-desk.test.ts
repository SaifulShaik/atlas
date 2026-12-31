import { describe, expect, it } from 'vitest';
import { digits, momentFrom, readDesk, readDuration, readMoments, ringText, sayClock, sayLength, sayMoment } from '../../shared/talk/desk.ts';
import { understand, type Known } from '../../shared/talk/fast.ts';
import { readStep, type Step } from '../../shared/routines.ts';
import { readDay } from '../../shared/tidy/thoughts.ts';

const today = '2026-03-04'; // a Wednesday
const ask = (text: string, hasDesk = true) => readDesk(text, { today, hasDesk }, (words) => readDay(words, today));

describe('numbers and lengths in words', () => {
  it('reads numbers the way they are said', () => {
    expect(digits('twenty five dollars and two hundred steps')).toBe('25 dollars and 200 steps');
    expect(digits('someone alone')).toBe('someone alone');
  });

  it('reads lengths', () => {
    const lengths: [string, number][] = [['10 minutes', 600], ['ten minutes', 600], ['an hour', 3600], ['half an hour', 1800], ['an hour and a half', 5400], ['1 hour 20 minutes', 4800], ['two and a half hours', 9000], ['90 seconds', 90], ['twenty five min', 1500], ['1h', 3600]];
    for (const [words, seconds] of lengths) expect(readDuration(words), words).toBe(seconds);
    for (const words of ['a while', '10 dogs', '3 days', '', 'minutes']) expect(readDuration(words), words).toBeNull();
  });

  it('knows that "at 7" can be two moments, and takes the next', () => {
    expect(readMoments('7')).toEqual([420, 1140]);
    expect(readMoments('7', true)).toEqual([420]);
    expect(readMoments('7:30 pm')).toEqual([1170]);
    expect(readMoments('6 in the morning')).toEqual([360]);
    expect(readMoments('19:15')).toEqual([1155]);
    expect(readMoments('25')).toBeNull();
    const at = (time: string): Date => new Date(`${today}T${time}:00`);
    expect(momentFrom([420, 1140], null, at('15:00'), today)).toEqual(at('19:00'));
    expect(momentFrom([420, 1140], null, at('22:00'), today)).toEqual(new Date('2026-03-05T07:00:00'));
    expect(momentFrom([420], null, at('08:00'), today)).toEqual(new Date('2026-03-05T07:00:00'));
  });
});

describe('small things for the desk', () => {
  it('sets timers, with and without a reason', () => {
    for (const text of ['set a timer for 10 minutes', 'set a 10 minute timer', 'timer 10 minutes', 'start a ten minute timer']) expect(ask(text), text).toEqual({ do: 'timer', after: 600, what: null });
    for (const text of ['remind me in 20 minutes to check the oven', 'remind me to check the oven in 20 minutes', 'tell me in 20 minutes to check the oven']) expect(ask(text), text).toEqual({ do: 'timer', after: 1200, what: 'check the oven' });
    expect(ask('set a timer for 5 minutes for the pasta')).toEqual({ do: 'timer', after: 300, what: 'pasta' });
    for (const text of ['how much time is left on the timer', 'how long is left', 'how much time do i have left']) expect(ask(text), text).toEqual({ do: 'timers' });
    for (const text of ['stop the timer', 'cancel all my timers', 'turn off the alarm']) expect(ask(text), text).toEqual({ do: 'noTimers' });
  });

  it('sets alarms', () => {
    expect(ask('set an alarm for 7')).toEqual({ do: 'alarm', at: [420, 1140], day: null });
    expect(ask('wake me up at 7')).toEqual({ do: 'alarm', at: [420], day: null });
    expect(ask('wake me up at 6:30 tomorrow')).toEqual({ do: 'alarm', at: [390], day: '2026-03-05' });
    expect(ask('set an alarm for tomorrow at 8 am')).toEqual({ do: 'alarm', at: [480], day: '2026-03-05' });
    expect(ask('wake me up in half an hour')).toEqual({ do: 'timer', after: 1800, what: 'wake up' });
  });

  it('turns the volume', () => {
    const volumes: [string, object][] = [['volume up', { by: 12 }], ['turn it down', { by: -12 }], ['turn the volume up a lot', { by: 36 }], ['turn down the music', { by: -12 }], ['louder', { by: 12 }], ['set the volume to fifty percent', { to: 50 }], ['volume 30', { to: 30 }], ['full volume', { to: 100 }], ['mute the sound', { isMuted: true }], ['unmute', { isMuted: false }]];
    for (const [text, volume] of volumes) expect(ask(text), text).toEqual({ do: 'volume', volume });
    expect(ask('volume 300')).toBeNull();
  });

  it('keeps out of what is meant for somebody else, and does nothing on a Mac in a browser', () => {
    for (const text of ['turn it off', 'the time is right', 'what is the time of my exam', 'help me with my essay', 'remind me to call Ana', 'timer', 'wake me when Ana comes', 'turn up at the party']) expect(ask(text), text).toBeNull();
    expect(ask('set a timer for 10 minutes', false)).toBeNull();
    expect(ask('what time is it', false)).toEqual({ do: 'clock', ask: 'time' });
  });

  it('says it like a person', () => {
    const now = new Date(`${today}T14:05:00`);
    expect(sayClock('time', now, today)).toBe("It's 2:05 pm.");
    expect(sayClock('day', now, today)).toMatch(/^It's Wednesday,? 4 March 2026\.$/);
    expect([600, 5400, 61, 1].map(sayLength)).toEqual(['10 minutes', '1 hour and 30 minutes', '1 minute and 1 second', '1 second']);
    expect(ringText(null, 600)).toBe("Time's up. Your 10 minute timer is done.");
    expect(ringText('check the oven', 60)).toBe("Time's up: check the oven.");
    expect(sayMoment(new Date('2026-03-05T07:00:00'), now, today)).toBe('at 7 am tomorrow');
  });
});

describe('everyday sentences', () => {
  const step = (raw: string, line: number): Step => ({ ...readStep(raw), raw, line, path: 'R.md', kind: 'step' });
  const known: Known = { today, currency: 'CAD', trains: true, areas: [], apps: ['Notes'], steps: ['06:10 Run outside (15 min)', 'Creatine', 'Read (50 pages)'].map(step), noteNamed: () => null };
  const say = (text: string) => understand(text, known);

  it('knows about free time and the routine', () => {
    expect(say('Am I free at 3?')).toEqual([{ do: 'free', day: today, start: 900 }]);
    expect(say('Am I free tomorrow at 10?')).toEqual([{ do: 'free', day: '2026-03-05', start: 600 }]);
    expect(say('Am I free on Friday?')).toEqual([{ do: 'free', day: '2026-03-06', start: null }]);
    expect(say('Did I run today?')).toMatchObject([{ do: 'step', ask: 'did', step: { name: 'Run outside' } }]);
    expect(say('Did I take my creatine?')).toMatchObject([{ do: 'step', ask: 'did', step: { name: 'Creatine' } }]);
    expect(say('When do I run?')).toMatchObject([{ do: 'step', ask: 'when', step: { name: 'Run outside' } }]);
    expect(say("I'm done reading")).toMatchObject([{ do: 'tick', steps: [{ name: 'Read' }] }]);
    expect(say('I took my creatine and did my run')).toMatchObject([{ do: 'tick', steps: [{ name: 'Creatine' }, { name: 'Run outside' }] }]);
    expect(say("What's left today?")).toEqual([{ do: 'day', day: today }]);
    expect(say('When is my next meeting?')).toEqual([{ do: 'next', only: 'event' }]);
    expect(say('Did I pay the rent?')).toBeNull();
  });

  it('puts the day and the time of a reminder where they belong', () => {
    const event = (title: string, day: string, start: number) => [{ do: 'event', event: { title, day, start, length: null, meeting: false }, rings: true }];
    expect(say('Remind me at 5 to call Mum')).toEqual(event('Call Mum', today, 1020));
    expect(say('Remind me to call Mum at 5')).toEqual(event('Call Mum', today, 1020));
    expect(say('Remind me tomorrow at 9 am to call Mum')).toEqual(event('Call Mum', '2026-03-05', 540));
    expect(say('Remind me tomorrow morning to take the bins out')).toEqual([{ do: 'task', text: 'Take the bins out', due: '2026-03-05' }]);
    expect(say('Remind me to pay rent on the first')).toEqual([{ do: 'task', text: 'Pay rent', due: '2026-04-01' }]);
    expect(say('Remind me to pay rent on the 15th')).toEqual([{ do: 'task', text: 'Pay rent', due: '2026-03-15' }]);
  });

  it('knows money without its name', () => {
    expect(say('I paid 45.50 for groceries')).toMatchObject([{ do: 'spent', expense: { amount: 45.5, currency: 'CAD' } }]);
    expect(say('I spent twenty bucks on gas')).toMatchObject([{ do: 'spent', expense: { amount: 20 } }]);
    expect(say('I spent 2 hours on homework')).toBeNull();
  });
});
