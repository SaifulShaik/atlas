import { describe, expect, it } from 'vitest';
import { plainName, readDescription, shortDescription } from '../../shared/skills.ts';

describe('names for people', () => {
  it.each([
    ['weekly-seo-report', 'Weekly SEO report'],
    ['ios_release', 'iOS release'],
    ['github-tidy', 'GitHub tidy'],
    ['Already Named', 'Already Named'],
    ['invoice', 'Invoice'],
    ['', ''],
  ])('%s becomes %s', (name, wanted) => expect(plainName(name)).toBe(wanted));
});

describe('descriptions for people', () => {
  it('starts with what the skill does', () => {
    expect(shortDescription('Plan a garden: beds, seeds and watering. Use when the user asks for a garden plan or says "/garden".')).toBe('Plan a garden: beds, seeds and watering');
  });

  it('turns "Use when" into a use', () => {
    expect(shortDescription('Use when asked to draft a menu for a small café. Checks prices with menu_check.py.')).toBe('Draft a menu for a small café');
    expect(shortDescription('Use for any question about bread. Not for cake.')).toBe('Any question about bread');
    expect(shortDescription('This skill should be used when the user wants to sort old photos.')).toBe('Sort old photos');
    expect(shortDescription("Use before planting a tree. Do not use for hedges.")).toBe('Before planting a tree');
  });

  it('speaks to the founder', () => {
    expect(readDescription("Reads the user's garden diary. Use when the user shares a diary and wants a summary.")).toMatchObject({ does: ['Reads your garden diary'], goodFor: ['When you share a diary and want a summary'] });
  });

  it('sorts sentences and drops trigger words', () => {
    const text = readDescription('Plan a trip by train. Use when booking tickets or comparing routes. Triggers on: "train", "rail", "ticket". Not for flights. Never use for buses.');
    expect(text.does).toEqual(['Plan a trip by train']);
    expect(text.goodFor).toEqual(['Booking tickets or comparing routes']);
    expect(text.notFor).toHaveLength(2);
  });

  it('takes out scripts, commands and example phrases', () => {
    const line = shortDescription('Count birds in a garden with bird_count.py and write a list ("count my birds", "how many birds"). Use for /birds.');
    expect(line).toBe('Count birds in a garden and write a list');
  });

  it('keeps dots that are not the end of a sentence', () => {
    expect(shortDescription('Explain Art. 12 of the house rules, e.g. Quiet hours, to new neighbours.')).toBe('Explain Art. 12 of the house rules, e.g. Quiet hours, to new neighbours');
    expect(shortDescription('Clean up .env files in a project.')).toBe('Clean up .env files in a project');
  });

  it('shortens long lines at a comma and copes with nothing', () => {
    const long = shortDescription(`Bake ${Array.from({ length: 40 }, (_, i) => `loaf ${i}`).join(', ')}.`);
    expect(long.length).toBeLessThanOrEqual(151);
    expect(long).toMatch(/loaf \d+…$/);
    expect(shortDescription('')).toBe('');
  });
});
