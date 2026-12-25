import { useMemo } from 'react';
import type { NoteMeta, NotePath, Settings } from '../../../shared/types.ts';
import type { Graph } from '../../../shared/links.ts';
import { isTemplate, useGraph, useNotes, useSettings } from '../../store/vault.ts';
import type { BrainData, BrainNode } from './types.ts';

/** Turns the vault into points and lines for the brain. Templates stay out. */
export function toBrainData(notes: Map<NotePath, NoteMeta>, graph: Graph, settings: Settings): BrainData {
  const areas = new Map(settings.areas.map((area) => [area.id, area]));
  const nodes: BrainNode[] = [];
  for (const note of notes.values()) {
    if (isTemplate(note.path, settings)) continue;
    const area = note.area ? areas.get(note.area) : undefined;
    nodes.push({ id: note.path, title: note.title, area: note.area, region: area?.region ?? 'brainstem', hue: area?.hue ?? null, degree: graph.degree(note.path), created: note.created });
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

export function useBrainData(): BrainData {
  const notes = useNotes();
  const graph = useGraph();
  const settings = useSettings();
  return useMemo(() => toBrainData(notes, graph, settings), [notes, graph, settings]);
}
