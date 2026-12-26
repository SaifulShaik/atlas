import { useMemo } from 'react';
import type { NoteMeta, NotePath, Settings } from '../../../shared/types.ts';
import type { Graph } from '../../../shared/links.ts';
import { today } from '../../lib/time.ts';
import { marksOf } from '../../store/records.ts';
import { isTemplate, useGraph, useNotes, useSettings, useVault } from '../../store/vault.ts';
import type { BrainData, BrainNode, Mark } from './types.ts';

/** Turns the vault into points and lines for the brain. Templates stay out. */
export function toBrainData(notes: Map<NotePath, NoteMeta>, graph: Graph, settings: Settings, marks: ReadonlyMap<NotePath, Mark> = new Map()): BrainData {
  const areas = new Map(settings.areas.map((area) => [area.id, area]));
  const nodes: BrainNode[] = [];
  for (const note of notes.values()) {
    if (isTemplate(note.path, settings)) continue;
    const area = note.area ? areas.get(note.area) : undefined;
    nodes.push({ id: note.path, title: note.title, area: note.area, region: area?.region ?? 'brainstem', hue: area?.hue ?? null, mark: marks.get(note.path), degree: graph.degree(note.path), created: note.created });
  }
  const shown = new Set(nodes.map((node) => node.id));
  const seen = new Set<string>();
  const edges: [string, string][] = [];
  for (const [from, targets] of graph.out) {
    for (const to of targets) {
      const key = from < to ? `${from}\n${to}` : `${to}\n${from}`;
      if (seen.has(key) || !shown.has(from) || !shown.has(to)) continue;
      seen.add(key);
      edges.push([from, to]);
    }
  }
  return { nodes, edges };
}

const sameNode = (a: BrainNode, b: BrainNode | undefined): boolean =>
  !!b && a.id === b.id && a.title === b.title && a.region === b.region && a.hue === b.hue && a.mark === b.mark && a.degree === b.degree && a.created === b.created;

let latest: BrainData = { nodes: [], edges: [] };

/** Most edits change neither notes nor links. Keeping the old object then saves all the work that follows from it. */
export function steady(next: BrainData): BrainData {
  const same =
    next.nodes.length === latest.nodes.length &&
    next.edges.length === latest.edges.length &&
    next.nodes.every((node, i) => sameNode(node, latest.nodes[i])) &&
    next.edges.every(([from, to], i) => from === latest.edges[i]![0] && to === latest.edges[i]![1]);
  if (!same) latest = next;
  return latest;
}

export function useBrainData(): BrainData {
  const notes = useNotes();
  const graph = useGraph();
  const settings = useSettings();
  // Looked at again when something else draws the view, never by a clock.
  const marks = useVault((state) => marksOf(state, today()));
  return useMemo(() => steady(toBrainData(notes, graph, settings, marks)), [notes, graph, settings, marks]);
}
