import type { Area, AreaId, NoteMeta, SkillMeta } from '../../../shared/types.ts';
import { fold, makeFinder } from '../../../shared/fuzzy.ts';
import { plainName, shortDescription } from '../../../shared/skills.ts';

/** A skill with the texts the lists show, worked out once. */
export interface ListedSkill {
  skill: SkillMeta;
  name: string;
  line: string;
}

export const listSkills = (skills: SkillMeta[]): ListedSkill[] =>
  skills.map((skill) => ({ skill, name: plainName(skill.name), line: shortDescription(skill.description) })).sort((a, b) => a.name.localeCompare(b.name));

export const sourceName = ({ source, plugin }: SkillMeta): string => (source === 'plugin' ? plainName(plugin ?? 'plugin') : source === 'vault' ? 'This vault' : 'Yours');

/** Playbooks may leave out the plugin: "answer-ticket" also finds "desk:answer-ticket". */
export const findSkill = <T extends { id: string }>(skills: T[], id: string): T | undefined => skills.find((skill) => skill.id === id) ?? skills.find((skill) => skill.id.endsWith(`:${id}`));

/** The skill a note names in its properties. Such notes are playbooks. */
export const playbookSkill = ({ props }: NoteMeta): string | null => (typeof props.skill === 'string' && props.skill.trim()) || null;

/** Finds skills by name first, then by what their description says. */
export function makeSkillFinder(list: ListedSkill[]): (query: string) => ListedSkill[] {
  const find = makeFinder(list, ({ skill, name }) => ({ name, also: [skill.id], place: sourceName(skill) }));
  const texts = list.map((item) => ({ item, text: fold(item.skill.description) }));
  return (query) => {
    const byName = find(query, 500).map(({ item }) => item);
    const words = fold(query).split(/\s+/).filter(Boolean);
    const seen = new Set(byName);
    const byText = texts.filter(({ item, text }) => !seen.has(item) && words.every((word) => text.includes(word))).map(({ item }) => item);
    // A name that only shares some letters is a worse match than a description with the whole word.
    const close = byName.filter(({ name, skill }) => words.every((word) => fold(`${name} ${skill.id}`).includes(word)));
    return [...close, ...byText, ...byName.filter((item) => !close.includes(item))];
  };
}

const COMMON = new Set('about after and are but for from has have how into its not one our that the their them then they this was what when who will with you your'.split(' '));
const wordsIn = (text: string): Set<string> =>
  new Set(
    fold(text)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length > 3 && !COMMON.has(word))
      .map((word) => word.replace(/(?:ing|es|s|e)$/, '')),
  );

/** Skills that could help with a note: the same subject first, then the same area. */
export function suggestSkills(note: NoteMeta, list: ListedSkill[], starred: string[], limit = 6): ListedSkill[] {
  const title = wordsIn(`${note.title} ${note.tags.join(' ')}`);
  const text = wordsIn(`${note.headings.map((heading) => heading.text).join(' ')} ${note.excerpt}`);
  return list
    .map((item) => {
      const name = wordsIn(item.name);
      const description = wordsIn(item.skill.description);
      let score = 0;
      for (const word of title) score += name.has(word) ? 6 : description.has(word) ? 2 : 0;
      for (const word of text) score += name.has(word) ? 2 : description.has(word) ? 0.5 : 0;
      if (score) score += (note.area && item.skill.area === note.area ? 3 : 0) + (starred.includes(item.skill.id) ? 1.5 : 0);
      else if (note.area && item.skill.area === note.area) score = starred.includes(item.skill.id) ? 2 : 0.5;
      return { item, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ item }) => item);
}

const EXAMPLES: Record<AreaId, string> = {
  strategy: 'Tell me what could go wrong with this. End with one recommendation and the two risks that matter.',
  product: 'Turn this into a short spec: the problem, who has it, and what we build first.',
  engineering: 'Plan this in small steps, and say what to test after each one.',
  marketing: 'Write a first version for people who have never heard of us, with three headlines to choose from.',
  sales: 'Write what I should send them next. Keep it short and end with one question.',
  operations: 'Check this and list what is missing or risky, as tasks with a date.',
  people: 'Write questions that show how somebody works, and what a good answer sounds like.',
  knowledge: 'Sum this up on one page: what it claims, how sure it is, and what we could try.',
};

/** An example of what to ask for, close to the subject of the skill. */
export const exampleFor = (area: AreaId | null): string => EXAMPLES[area ?? ''] ?? 'Read this and write down what I should do next. Keep it to one page.';

/** Links to the skill's own files lead nowhere inside the app, so only their words stay. */
export const withoutFileLinks = (markdown: string): string => markdown.replace(/(?<!!)\[([^\]\n]+)\]\((?![a-z][a-z\d+.-]*:|\/\/|#)[^)\n]*\)/gi, '$1');

/** A new playbook. It works as it is, and shows where to put the founder's own words. */
export const playbookText = ({ id, area }: SkillMeta): string => `---
skill: ${/^[\w:.-]+$/.test(id) ? id : JSON.stringify(id)}
---
## Read first

- the notes this is about

## Do this

1. ${exampleFor(area)}
2. Use only facts from the notes, and say what is missing.

## Before you say yes

Check the names and the numbers.
`;

export interface AreaCount {
  id: AreaId | null;
  name: string;
  count: number;
}

/** How many skills each area has, in the founder's order, with the unsorted ones last. */
export function countAreas(list: ListedSkill[], areas: Area[]): AreaCount[] {
  const count = (id: AreaId | null): number => list.filter(({ skill }) => skill.area === id).length;
  const all: AreaCount[] = [...areas.map(({ id, name }) => ({ id, name, count: count(id) })), { id: null, name: 'Other', count: count(null) }];
  return all.filter((area) => area.count > 0);
}
