import { buildGraph, type Graph } from '../../shared/links.ts';
import type { Router } from '../http.ts';
import type { Notebook } from '../notebook.ts';
import { search } from '../search.ts';

const MAX_LIMIT = 1000;

const graphs = new WeakMap<Notebook, { graph: Graph | null }>();

/** The links between notes, worked out again only after a change. */
function graphOf(notebook: Notebook): Graph {
  let kept = graphs.get(notebook);
  if (!kept) {
    const fresh = (kept = { graph: null });
    graphs.set(notebook, kept);
    notebook.onChange(() => (fresh.graph = null));
  }
  return (kept.graph ??= buildGraph(notebook.list()));
}

export default (router: Router): Router =>
  router.get('/api/search', (req, _res, { notebook, settings }) => {
    const limit = Number(req.url.searchParams.get('limit') ?? 100);
    return search(req.url.searchParams.get('q') ?? '', {
      notes: notebook.entries(),
      settings: settings.value,
      degree: graphOf(notebook).degree,
      limit: Number.isInteger(limit) ? Math.min(Math.max(limit, 1), MAX_LIMIT) : 100,
    });
  });
