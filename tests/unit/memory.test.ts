import { describe, expect, it } from 'vitest';
import { parseNote } from '../../shared/parse.ts';
import { asFact, factsAbout, memoryForClaude, readMemory, sayMemory, toYou, type Fact } from '../../shared/memory.ts';
import { understand, type Known } from '../../shared/talk/fast.ts';

const facts: Fact[] = ["I'm allergic to shellfish", 'My sister is called Mia', 'I like short answers', 'My bike is blue'].map((text, i) => ({ path: 'Daily/Memory.md', line: i + 5, text }));
const known: Known = { today: '2026-12-28', areas: [], steps: [], noteNamed: () => null, memory: facts };
const say = (text: string) => understand(text, known);

describe('what Atlas is told to remember', () => {
  it('keeps the words, and no tasks', () => {
    for (const text of ["Remember that I'm allergic to nuts.", "Hey Atlas, please remember that I'm allergic to nuts", "remember I'm allergic to nuts", "keep in mind that I'm allergic to nuts", "don't forget that I'm allergic to nuts"]) expect(say(text), text).toEqual([{ do: 'remember', text: "I'm allergic to nuts" }]);
    expect(say('Remember my brother lives in Lisbon')).toEqual([{ do: 'remember', text: 'My brother lives in Lisbon' }]);
    expect(say('remember to call the bank')).toMatchObject([{ do: 'task', text: 'Call the bank' }]);
    expect(say("don't forget to call the bank tomorrow")).not.toMatchObject([{ do: 'remember' }]);
    for (const text of ['remember that I have to call Ana', "remember that I'm at the dentist tomorrow", 'remember the milk', 'remember that my exam is on Friday', 'note that Dunmarrow wants a discount']) expect(say(text)?.[0]?.do, text).not.toBe('remember');
  });

  it('keeps no secrets', () => {
    for (const text of ['remember that my password is swordfish', 'remember my card is 4242 4242 4242 4242', 'remember that my bank pin is 1234']) expect(say(text), text).toEqual([{ do: 'remember', text: null }]);
    expect(asFact('4242 4242 4242 4242')).toBeNull();
  });

  it('finds what somebody means', () => {
    expect(say('What do you know about me?')).toEqual([{ do: 'recall', about: null }]);
    expect(say('what do you remember about my sister')).toEqual([{ do: 'recall', about: 'my sister' }]);
    // That may stand in a note, and Claude knows those.
    expect(say('what do you know about pricing')).toBeNull();
    expect(say("forget that I'm allergic to shellfish")).toEqual([{ do: 'forget', facts: [facts[0]] }]);
    expect(say('forget about my bike')).toEqual([{ do: 'forget', facts: [facts[3]] }]);
    expect(say('forget what I said about my sister')).toEqual([{ do: 'forget', facts: [facts[1]] }]);
    expect(say('forget it')?.[0]?.do).not.toBe('forget');
    expect(factsAbout('my', facts)).toEqual([]);
  });

  it('turns the words around to say them', () => {
    expect(toYou("I'm allergic, and my sister told me I am loud")).toBe("you're allergic, and your sister told you you're loud");
    expect(toYou('I was in Lima. Iris is mine')).toBe('you were in Lima. Iris is yours');
    expect(sayMemory(facts.slice(0, 2), null)).toBe("I remember that you're allergic to shellfish and your sister is called Mia.");
    expect(sayMemory([...facts, ...facts], null)).toMatch(/^I remember 8 things\. The latest are that /);
    expect(sayMemory([], null)).toContain("You haven't told me anything");
  });

  it('reads the note, and gives Claude the latest of it', () => {
    const settings = { folders: { inbox: 'Inbox', daily: 'Daily', templates: 'Templates', files: 'Files' } };
    const note = parseNote({ path: 'Daily/Memory.md', content: '---\ntype: memory\n---\n\n- I like tea\n- \n- I live near a lake\n', created: 0, modified: 0, rev: '', areas: [] });
    const read = readMemory([note], settings);
    expect(read.map(({ text, line }) => [text, line])).toEqual([['I like tea', 5], ['I live near a lake', 7]]);
    const many = memoryForClaude(Array.from({ length: 200 }, (_, i) => ({ path: '', line: i, text: `Fact ${i} ${'x'.repeat(300)}` })));
    expect(many.at(-1)).toMatch(/^Fact 199 /);
    expect(many.join('').length).toBeLessThanOrEqual(2400);
  });
});
