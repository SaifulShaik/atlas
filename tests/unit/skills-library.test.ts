import { describe, expect, it } from 'vitest';
import type { Area, NoteMeta, SkillMeta } from '../../shared/types.ts';
import { countAreas, exampleFor, findSkill, listSkills, makeSkillFinder, playbookSkill, playbookText, sourceName, suggestSkills, withoutFileLinks } from '../../client/features/skills/library.ts';

const skill = (id: string, description: string, area: string | null = null, more: Partial<SkillMeta> = {}): SkillMeta =>
  ({ id, name: id.split(':').at(-1)!, description, area, source: 'personal', ...more }) as SkillMeta;

const list = listSkills([
  skill('price-check', 'Compare pricing tiers with what customers pay today.', 'strategy'),
  skill('proposal-outline', 'Outline a sales proposal: the problem, the offer, the price and the next step.', 'sales'),
  skill('desk:answer-ticket', 'Answer a support ticket kindly.', 'operations', { source: 'plugin', plugin: 'help-desk' }),
  skill('bug-hunt', 'Find and fix a bug in a codebase.', 'engineering'),
  skill('odd-one', 'Something else entirely.'),
]);
const names = (found: typeof list): string[] => found.map(({ name }) => name);
const note = (more: Partial<NoteMeta>): NoteMeta => ({ title: 'Untitled', tags: [], headings: [], excerpt: '', area: null, props: {}, ...more }) as NoteMeta;

describe('the list of skills', () => {
  it('sorts by the name people read, and says where a skill comes from', () => {
    expect(names(list)).toEqual(['Answer ticket', 'Bug hunt', 'Odd one', 'Price check', 'Proposal outline']);
    expect(list.map(({ skill: one }) => sourceName(one))).toEqual(['Help desk', 'Yours', 'Yours', 'Yours', 'Yours']);
  });

  it('counts the areas in their order, with the unsorted ones last and empty ones left out', () => {
    const areas = ['sales', 'people', 'strategy'].map((id) => ({ id, name: id })) as Area[];
    expect(countAreas(list, areas).map(({ name, count }) => `${name} ${count}`)).toEqual(['sales 1', 'strategy 1', 'Other 1']);
  });
});

describe('finding a skill', () => {
  const find = makeSkillFinder(list);
  it('puts names before descriptions', () => {
    expect(names(find('price'))).toEqual(['Price check', 'Proposal outline']);
  });
  it('needs every word', () => {
    expect(names(find('sales price'))).toEqual(['Proposal outline']);
    expect(find('zzzz')).toEqual([]);
  });
  it('knows a plugin skill without its plugin', () => {
    const all = list.map((item) => item.skill);
    expect(findSkill(all, 'answer-ticket')?.id).toBe('desk:answer-ticket');
    expect(findSkill(all, 'ticket')).toBeUndefined();
  });
});

describe('suggestions for a note', () => {
  it('prefers the subject of the note to its area', () => {
    const about = note({ title: 'Price per town', area: 'sales' });
    expect(names(suggestSkills(about, list, []))[0]).toBe('Price check');
  });
  it('falls back to the area, and suggests nothing for a note that says nothing', () => {
    expect(names(suggestSkills(note({ title: 'Xyz', area: 'engineering' }), list, []))).toEqual(['Bug hunt']);
    expect(suggestSkills(note({ title: 'Xyz' }), list, ['odd-one'])).toEqual([]);
  });
});

describe('the text of a skill', () => {
  it('has no links to files that only the skill can reach', () => {
    expect(withoutFileLinks('See [the guide](references/guide.md) and [`tiers`](./scripts/tiers.py "x").')).toBe('See the guide and `tiers`.');
    const kept = '[site](https://example.com) [part](#steps) ![shot](a.png) [[Note]] - [ ] task';
    expect(withoutFileLinks(kept)).toBe(kept);
  });
});

describe('playbooks', () => {
  it('are notes that name a skill', () => {
    expect(playbookSkill(note({ props: { skill: ' price-check ' } }))).toBe('price-check');
    for (const props of [{}, { skill: '' }, { skill: 3 }, { skill: ['a'] }]) expect(playbookSkill(note({ props: props as NoteMeta['props'] }))).toBeNull();
  });
  it('start with text that works for the area, and with a safe name', () => {
    expect(playbookText(skill('desk:answer-ticket', '', 'operations'))).toContain(`skill: desk:answer-ticket\n---`);
    expect(playbookText(skill('odd # name', ''))).toContain('skill: "odd # name"\n---');
    expect(playbookText(skill('x', '', 'sales'))).toContain(exampleFor('sales'));
    expect(exampleFor('an-area-of-their-own')).toBe(exampleFor(null));
  });
});
