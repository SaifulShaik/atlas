import type { NoteMeta, OpenNote } from '../../shared/types.ts';
import { inFolder } from '../../shared/paths.ts';
import { PLAN_TYPE } from '../../shared/plans.ts';
import { textOf } from '../../shared/records.ts';
import type { Core } from '../context.ts';
import { isPlaybook, openParts } from './fill.ts';

/** Notes Atlas writes in its own form. An empty line in them is no question. */
const OWN_TYPES = new Set(['source', 'subscription', 'defect', 'event', 'routine', PLAN_TYPE]);

/** Every note with something to fill in. Templates are meant to be empty, and a day that is over stays as it was. */
export function openNotes({ notebook, settings }: Pick<Core, 'notebook' | 'settings'>): OpenNote[] {
  const { areas, folders } = settings.value;
  const order = new Map(areas.map(({ id }, i) => [id, i]));
  const isHome = ({ title, folder }: NoteMeta): boolean => title.toLowerCase() === folder.toLowerCase();
  return [...notebook.entries()]
    .filter(({ meta }) => ![folders.templates, folders.daily].some((folder) => inFolder(meta.path, folder)) && !OWN_TYPES.has(textOf(meta.props, 'type')?.toLowerCase() ?? ''))
    .map(({ meta, content }) => ({ meta, parts: openParts(meta, content) }))
    .filter(({ parts }) => parts.length)
    .sort((a, b) => (order.get(a.meta.area ?? '') ?? 99) - (order.get(b.meta.area ?? '') ?? 99) || Number(isHome(b.meta)) - Number(isHome(a.meta)) || Number(isPlaybook(a.meta)) - Number(isPlaybook(b.meta)) || a.meta.path.localeCompare(b.meta.path))
    .map(({ meta, parts }) => ({ path: meta.path, playbook: isPlaybook(meta), open: parts.length, first: parts.slice(0, 3).map(({ asks }) => asks) }));
}
