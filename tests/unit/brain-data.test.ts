// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { steady, toBrainData } from '../../client/features/brain/data.ts';
import { graphOf } from '../../client/store/vault.ts';
import { DEFAULT_SETTINGS } from '../../server/settings.ts';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { parseNote } from '../../shared/parse.ts';
import type { Settings } from '../../shared/types.ts';

const settings: Settings = { ...DEFAULT_SETTINGS, areas: DEFAULT_AREAS };

function brainOf(files: Record<string, string>) {
  const notes = new Map(Object.entries(files).map(([path, content], created) => [path, parseNote({ path, content, created, modified: 0, rev: content, areas: DEFAULT_AREAS })]));
  return toBrainData(notes, graphOf(notes), settings);
}

const files = {
  'Strategy/Pricing.md': 'See [[Pipeline]] and [[Pipeline]] again.',
  'Sales/Pipeline.md': 'Back to [[Pricing]].',
  'Inbox/Idea.md': 'A thought about [[Call]].',
  'Templates/Call.md': 'With [[Pricing]].',
};

it('turns notes and links into points and lines', () => {
  const { nodes, edges } = brainOf(files);
  expect(nodes.map(({ id, region, hue }) => [id, region, hue])).toEqual([
    ['Strategy/Pricing.md', 'frontal-left', 0],
    ['Sales/Pipeline.md', 'temporal-right', 4],
    // Notes that are not sorted yet wait in the brainstem.
    ['Inbox/Idea.md', 'brainstem', null],
  ]);
  // Each pair counts once, and templates stay out.
  expect(edges).toEqual([['Strategy/Pricing.md', 'Sales/Pipeline.md']]);
});

it('keeps the same data while only the text changes', () => {
  const first = steady(brainOf(files));
  expect(steady(brainOf({ ...files, 'Inbox/Idea.md': 'Another thought about [[Call]].' }))).toBe(first);
  expect(steady(brainOf({ ...files, 'Inbox/Idea.md': 'Now about [[Pricing]].' }))).not.toBe(first);
});
