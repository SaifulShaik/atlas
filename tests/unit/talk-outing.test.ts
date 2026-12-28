import { describe, expect, it } from 'vitest';
import { greeting, isBack, readName, readOuting } from '../../shared/talk/outing.ts';
import { understand, type Known } from '../../shared/talk/fast.ts';

const known: Known = { today: '2026-12-28', areas: [], steps: [], noteNamed: () => null };
const asks = (text: string): string | undefined => readOuting(text)?.question;

describe('going out', () => {
  it('knows what to ask afterwards', () => {
    expect(readOuting("I'm going out for a run")).toEqual({ wish: 'Have a good run.', question: 'How was your run?' });
    expect(asks('going for a walk now')).toBe('How was your walk?');
    expect(asks("I'm heading out for a bike ride")).toBe('How was your bike ride?');
    expect(asks("I'm off to the gym")).toBe('How was the gym?');
    expect(asks('I am going to work')).toBe('How was work?');
    expect(asks("I'm going to my sister's place")).toBe("How was your sister's place?");
    for (const text of ["I'm going out", "I'm leaving", "I'm leaving the house", 'heading out', 'be right back', "I'll be right back"]) expect(asks(text), text).toBe('How was it out there?');
  });

  it('leaves plans and everything else alone', () => {
    for (const text of ["I'm going to call Ana", "I'm going for a run tomorrow", "I'm going for a run at 5", "I'm going to bed", "I'm going to the gym on Friday", "I'm not going out", "I'm going crazy", "I'm going home", 'going', 'off', "I'm going to need a new plan for the launch"]) expect(asks(text), text).toBeUndefined();
  });

  it('is understood without Claude, with "Hey Atlas" in front', () => {
    expect(understand("Hey Atlas, I'm going out for a run.", known)).toEqual([{ do: 'out', outing: { wish: 'Have a good run.', question: 'How was your run?' } }]);
    expect(understand("Hey Atlas, I'm back!", known)).toEqual([{ do: 'back' }]);
    expect(understand('Call me Ana', known)).toEqual([{ do: 'name', name: 'Ana' }]);
  });

  it('knows who is back, and names', () => {
    for (const text of ["I'm back", "I'm home", 'home again', "hey i'm back home"]) expect(isBack(text), text).toBe(true);
    for (const text of ['back pain', 'take me back', "I'm back at work on Monday"]) expect(isBack(text), text).toBe(false);
    expect(readName('my name is mia')).toBe('Mia');
    for (const text of ['call me back', 'call me later', 'call me an ambulance', 'call mum']) expect(readName(text), text).toBeNull();
    expect(greeting('Ana', 'How was your run?')).toBe('Hey Ana, how was your run?');
    expect(greeting('', null)).toBe('Hey, welcome back.');
  });
});
