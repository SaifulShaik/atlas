import { describe, expect, it } from 'vitest';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import type { Area } from '../../shared/types.ts';
import { describeSkill } from '../../server/skills/find.ts';
import { makeSorter } from '../../server/skills/sort.ts';

const sort = makeSorter(DEFAULT_AREAS);
const area = (name: string, description: string): string | null => sort({ name, description }).area;

describe('sorting skills into areas', () => {
  it.each([
    ['price-ladder', 'Build pricing tiers and test them against a competitor.', 'strategy'],
    ['story-cards', 'Turn an idea into user stories for the product backlog.', 'product'],
    ['test-first', 'Write unit tests before the code, in TypeScript or Python.', 'engineering'],
    ['headline-lab', 'Write headlines for a landing page or a campaign.', 'marketing'],
    ['quiet-deal', 'Wake up a deal that went quiet: a follow-up to a prospect in the CRM.', 'sales'],
    ['invoice-sweep', 'Match invoices with expenses at the month-end.', 'operations'],
    ['first-hire', 'Write a job description and an interview loop for candidates.', 'people'],
    ['paper-digest', 'Summarize a research paper with its sources.', 'knowledge'],
  ])('%s', (name, description, wanted) => expect(area(name, description)).toBe(wanted));

  it('leaves unclear ones alone', () => {
    expect(area('hello', 'Says hello in a friendly way.')).toBeNull();
    expect(area('mixed', 'Sales and marketing.')).toBeNull();
    expect(area('', '')).toBeNull();
  });

  it('does not count what a skill is not for', () => {
    expect(area('garden', 'Plants flowers. Not for contracts, invoices or payroll.')).toBeNull();
  });

  it('looks for whole words', () => {
    // "ads" is in "roads", "pr" in "print".
    expect(sort({ name: 'roads', description: 'Print a map of roads.' }).points.marketing).toBe(0);
  });

  it('learns the words of areas the founder made', () => {
    const own: Area = { id: 'bakery', name: 'Bakery', folder: 'Bakery', region: 'frontal-left', hue: 0, purpose: 'Bread, ovens and recipes.' };
    const mine = makeSorter([own, ...DEFAULT_AREAS.slice(1)]);
    expect(mine({ name: 'sourdough', description: 'Adjust a bread recipe to your oven.' }).area).toBe('bakery');
    expect(makeSorter([])({ name: 'x', description: 'y' }).area).toBeNull();
  });
});

describe('reading a skill file', () => {
  it('takes the properties', () => {
    expect(describeSkill('---\nname: a\ndescription: "One. Two."\n---\nText')).toEqual({ name: 'a', description: 'One. Two.' });
  });

  it('falls back to the heading and the first paragraph', () => {
    expect(describeSkill('# Plan a day\n\n> A quote\n\nPlan one day\nin three steps.\n')).toEqual({ name: 'Plan a day', description: 'Plan one day in three steps.' });
    expect(describeSkill('---\nname: [broken\ndescription: Still: readable\n---\n# H\n')).toMatchObject({ description: 'Still: readable' });
    expect(describeSkill('---\nname: 12\n---\n')).toEqual({ name: '', description: '' });
  });
});
