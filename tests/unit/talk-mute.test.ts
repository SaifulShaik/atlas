import { describe, expect, it } from 'vitest';
import { ClaudeStream } from '../../server/runs/stream.ts';
import { readGoodbye } from '../../shared/talk/mute.ts';
import { NOTHING, sayUsage, since, total } from '../../shared/talk/usage.ts';
import { understand } from '../../shared/talk/fast.ts';

describe('saying goodbye', () => {
  it('is heard in many words', () => {
    for (const said of ['Bye', 'Good bye.', 'Goodbye, Atlas!', 'Okay bye Atlas', 'Bye bye', 'Thanks, bye.', "I'm talking to someone.", 'I’m talking to someone right now', "Hold on, I'm talking to my mom.", "I'm talking to Mia", "Sorry, I'm on a call.", 'Bye Atlas, I am talking to someone else', 'Go on mute', 'Atlas, mute.', 'Talk to you later', 'I gotta go. See ya later', "I'm not talking to you"]) expect(readGoodbye(said), said).toMatchObject({ isGoodbye: true, rest: '' });
  });
  it('comes after something to do', () => {
    expect(readGoodbye('I need to call the bank on Friday. Thanks, bye Atlas.')).toMatchObject({ isGoodbye: true, rest: 'I need to call the bank on Friday.' });
  });
  it('is not found where nobody says it', () => {
    for (const said of ["I'm talking to Mia on Friday at 3", 'I was talking to someone about the price', "I'm talking to investors", 'Remind me to say bye to Ana', 'Buy milk', 'Bye was the name of the song', "I'm on a call with the bank tomorrow", 'Okay, thanks', 'Mute the bell in the office'])
      expect(readGoodbye(said), said).toMatchObject({ isGoodbye: false, rest: said });
  });
});

describe('counting tokens', () => {
  it('takes the sum of an answer, and the pieces of one that was cut off, each once', () => {
    const stream = new ClaudeStream({ vault: '/', skill: null, tools: [], onStep: () => {} });
    const piece = (id: string, input: number) => stream.read(JSON.stringify({ type: 'assistant', message: { id, content: [], usage: { input_tokens: 2, cache_creation_input_tokens: input, cache_read_input_tokens: 100, output_tokens: 8 } } }));
    piece('a', 40);
    piece('a', 40);
    stream.read(JSON.stringify({ type: 'result', subtype: 'success', usage: { input_tokens: 2, cache_creation_input_tokens: 40, cache_read_input_tokens: 100, output_tokens: 20 } }));
    expect(stream.takeTokens()).toEqual({ fresh: 42, again: 100, wrote: 20 });
    expect(total(stream.takeTokens())).toBe(0);
    piece('b', 10);
    piece('c', 10);
    expect(stream.takeTokens()).toEqual({ fresh: 24, again: 200, wrote: 16 });
  });
  it('is told by day and by week', () => {
    const use = (wrote: number) => ({ ...NOTHING, times: 1, wrote });
    const log = { '2026-12-01': { talk: use(5), jobs: NOTHING, free: 9 }, '2026-12-22': { talk: use(400), jobs: NOTHING, free: 0 }, '2026-12-28': { talk: use(12_000), jobs: use(90_000), free: 0 } };
    expect(since(log, '2026-12-22').talk).toMatchObject({ times: 2, wrote: 12_400 });
    expect(sayUsage(log, '2026-12-28')).toBe("Today you've used about 102 thousand tokens with me, 90 thousand of them for jobs in the browser. In the last seven days it's 102 thousand.");
    expect(sayUsage({ ...log, '2026-12-28': { ...log['2026-12-28'], free: 7 } }, '2026-12-28')).toContain('102 thousand. I answered 7 of 10 things this week without Claude, which saved about 43 thousand tokens.');
    expect(sayUsage({ '2026-12-28': { talk: NOTHING, jobs: NOTHING, free: 2 } }, '2026-12-28')).toBe("You haven't used any tokens with me in the last seven days. I answered 2 of 2 things this week without Claude.");
    expect(sayUsage({}, '2026-12-28')).toContain("haven't used any");
    const known = { today: '2026-12-28', areas: [], steps: [], noteNamed: () => null };
    for (const said of ['How many tokens did I use?', 'How many tokens have I used today', "What's my token usage"]) expect(understand(said, known), said).toEqual([{ do: 'usage' }]);
  });
});

describe('who leaves is still welcomed back', () => {
  it.each(['Bye Atlas', 'bye', 'Okay, goodbye.', 'See you later, Atlas', 'I gotta go. Bye!', 'Buy milk. Bye, Atlas'])('%s', (said) => expect(readGoodbye(said)).toMatchObject({ isGoodbye: true, isLeaving: true }));
  it.each(["I'm talking to someone", 'Good night, Atlas', 'Go on mute', "Bye, I'm on a call"])('not: %s', (said) => expect(readGoodbye(said)).toMatchObject({ isGoodbye: true, isLeaving: false }));
});
