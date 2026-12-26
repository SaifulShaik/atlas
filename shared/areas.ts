import type { Area, AreaId, BrainRegion, Settings, WorkspaceKind } from './types.ts';
import { titleProblem, topFolder } from './paths.ts';

/** The eight lobes, in the order areas fill them. A brain has eight, so a company gets eight. */
export const REGIONS: BrainRegion[] = [
  'frontal-left',
  'frontal-right',
  'parietal-right',
  'temporal-left',
  'temporal-right',
  'parietal-left',
  'occipital-right',
  'occipital-left',
];

export const MAX_AREAS = REGIONS.length;

export const DEFAULT_AREAS: Area[] = [
  { id: 'strategy', name: 'Strategy', folder: 'Strategy', region: 'frontal-left', hue: 0, purpose: 'Goals, decisions, pricing, fundraising and the plan for the year.' },
  { id: 'product', name: 'Product', folder: 'Product', region: 'frontal-right', hue: 1, purpose: 'What we build and why: specs, roadmap, feedback and research.' },
  { id: 'engineering', name: 'Engineering', folder: 'Engineering', region: 'parietal-right', hue: 2, purpose: 'How it works: architecture, bugs, releases and tech choices.' },
  { id: 'marketing', name: 'Marketing', folder: 'Marketing', region: 'temporal-left', hue: 3, purpose: 'How people find us: positioning, content, launches and channels.' },
  { id: 'sales', name: 'Sales', folder: 'Sales', region: 'temporal-right', hue: 4, purpose: 'Customers, leads, calls, proposals and support.' },
  { id: 'operations', name: 'Operations', folder: 'Operations', region: 'parietal-left', hue: 5, purpose: 'Money, legal, tools and the routines that keep things running.' },
  { id: 'people', name: 'People', folder: 'People', region: 'occipital-right', hue: 6, purpose: 'Team, hiring, contacts, advisors and investors.' },
  { id: 'knowledge', name: 'Knowledge', folder: 'Knowledge', region: 'occipital-left', hue: 7, purpose: 'What we learned: books, articles, market notes and how-tos.' },
];

/** What a private life starts with. */
export const PERSONAL_AREAS: Area[] = [
  { id: 'projects', name: 'Projects', folder: 'Projects', region: 'frontal-left', hue: 0, purpose: 'Things with an end: a move, a repair, a course, a party.' },
  { id: 'ideas', name: 'Ideas', folder: 'Ideas', region: 'frontal-right', hue: 1, purpose: 'What you might do, make or give one day.' },
  { id: 'health', name: 'Health', folder: 'Health', region: 'parietal-right', hue: 2, purpose: 'Doctors, medicine, sleep, food and sport.' },
  { id: 'learning', name: 'Learning', folder: 'Learning', region: 'temporal-left', hue: 3, purpose: 'Books, courses, languages and skills to practise.' },
  { id: 'family', name: 'Family and friends', folder: 'Family and friends', region: 'temporal-right', hue: 4, purpose: 'The people close to you: birthdays, visits, presents and promises.' },
  { id: 'money', name: 'Money', folder: 'Money', region: 'parietal-left', hue: 5, purpose: 'Bills, savings, insurance, taxes and what you pay for every month.' },
  { id: 'home', name: 'Home', folder: 'Home', region: 'occipital-right', hue: 6, purpose: 'The place you live in: repairs, papers, plants, pets and the car.' },
  { id: 'travel', name: 'Travel', folder: 'Travel', region: 'occipital-left', hue: 7, purpose: 'Trips, bookings, packing and places to see.' },
];

/** The areas a new workspace starts with. */
export const startAreas = (kind: WorkspaceKind): Area[] => (kind === 'personal' ? PERSONAL_AREAS : DEFAULT_AREAS);

export function areaOfPath(path: string, areas: Area[]): AreaId | null {
  const top = topFolder(path).toLowerCase();
  if (!top) return null;
  return areas.find((area) => area.folder.toLowerCase() === top)?.id ?? null;
}

/** Folders that belong to the app rather than to an area. */
export function isSystemFolder(folder: string, folders: Settings['folders']): boolean {
  const name = folder.toLowerCase();
  return [folders.inbox, folders.daily, folders.templates, folders.files].some((f) => f.toLowerCase() === name);
}

/** Why an area cannot have this name, or null when it is fine. `others` are the names of the other areas. */
export function areaNameProblem(name: string, others: string[], folders: Settings['folders']): string | null {
  const wanted = name.trim();
  if (!wanted) return 'Give the area a name.';
  if (wanted.length > 40) return 'Use 40 characters or fewer.';
  if (isSystemFolder(wanted, folders)) return `Atlas needs the folder "${wanted}" for itself. Pick another name.`;
  if (others.some((other) => other.trim().toLowerCase() === wanted.toLowerCase())) return `Two areas are called "${wanted}".`;
  return titleProblem(wanted);
}

/**
 * Picks areas for a folder of notes that was not made by Atlas, such as an Obsidian vault.
 * The fullest top-level folders become areas; names of `usual` areas keep their lobe.
 */
export function guessAreas(counts: Map<string, number>, folders: Settings['folders'], usual = DEFAULT_AREAS): Area[] {
  const names = [...counts.entries()]
    .filter(([name, count]) => name && count > 0 && !isSystemFolder(name, folders))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_AREAS)
    .map(([name]) => name);
  if (!names.length) return usual.map((area) => ({ ...area }));

  const known = new Map(usual.map((area) => [area.name.toLowerCase(), area]));
  const areas: Area[] = [];
  const freeRegions = new Set(REGIONS);
  const freeHues = new Set(REGIONS.map((_, i) => i));
  for (const match of usual) {
    const name = names.find((folder) => folder.toLowerCase() === match.name.toLowerCase());
    if (!name) continue;
    areas.push({ ...match, folder: name, name });
    freeRegions.delete(match.region);
    freeHues.delete(match.hue);
  }
  for (const name of names) {
    if (known.has(name.toLowerCase())) continue;
    const region = [...freeRegions][0]!;
    const hue = [...freeHues][0]!;
    freeRegions.delete(region);
    freeHues.delete(hue);
    areas.push({ id: uniqueId(slug(name), areas), name, folder: name, region, hue, purpose: '' });
  }
  return areas;
}

/** A new area with the next free lobe and colour. */
export function makeArea(name: string, folder: string, areas: Area[]): Area {
  const hues = REGIONS.map((_, hue) => hue);
  return {
    id: uniqueId(slug(name), areas),
    name,
    folder,
    region: REGIONS.find((region) => !areas.some((area) => area.region === region)) ?? REGIONS[0]!,
    hue: hues.find((hue) => !areas.some((area) => area.hue === hue)) ?? 0,
    purpose: '',
  };
}

export const slug = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '') || 'area';

function uniqueId(id: string, areas: Area[]): string {
  let next = id;
  for (let n = 2; areas.some((area) => area.id === next); n++) next = `${id}-${n}`;
  return next;
}
