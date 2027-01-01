import { create } from 'zustand';
import type { Area, AreaId, NoteMeta, NotePath, Settings, VaultInfo } from '../../shared/types.ts';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { buildGraph, type Graph } from '../../shared/links.ts';
import { inFolder } from '../../shared/paths.ts';

export interface VaultState {
  status: 'loading' | 'ready' | 'failed';
  error: string | null;
  /** False while the connection to the local server is gone. */
  online: boolean;
  /** True when another workspace was opened and this page only stays for words somebody typed. */
  over: boolean;
  info: VaultInfo;
  settings: Settings;
  /** A new Map after every change, so it is safe to use as a memo key. */
  notes: Map<NotePath, NoteMeta>;
  folders: string[];
}

export const useVault = create<VaultState>()(() => ({
  status: 'loading',
  error: null,
  online: true,
  over: false,
  info: { name: '', path: '', version: '', firstRun: false, demo: false, workspace: '', kind: 'business' },
  settings: {
    version: 1,
    name: '',
    theme: 'dark',
    areas: DEFAULT_AREAS,
    folders: { inbox: 'Inbox', daily: 'Daily', templates: 'Templates', files: 'Files' },
    brain: { spin: true, labels: 'few', showSkills: true, showDefects: true },
    editor: { spellcheck: true, wide: false },
    reminders: { days: 3 },
    remoteImages: false,
    skills: { model: '', starred: [], areas: {} },
    talk: { model: 'haiku', morning: null, evening: null, setups: [], accounts: [], chrome: [], city: null, news: [] },
  },
  notes: new Map(),
  folders: [],
}));

export function applyNotes(changed: NoteMeta[], removed: NotePath[], folders?: string[]): void {
  useVault.setState((state) => {
    const notes = new Map(state.notes);
    for (const path of removed) notes.delete(path);
    for (const note of changed) notes.set(note.path, note);
    return { notes, folders: folders ?? state.folders };
  });
}

/** Remembers one result per input object, so expensive views of the vault are worked out once. */
function memo<K extends object, V>(make: (key: K) => V): (key: K) => V {
  const cache = new WeakMap<K, V>();
  return (key) => {
    let value = cache.get(key);
    if (value === undefined) cache.set(key, (value = make(key)));
    return value;
  };
}

export const graphOf = memo((notes: Map<NotePath, NoteMeta>): Graph => buildGraph([...notes.values()]));

/** Newest edit first. */
export const byRecent = memo((notes: Map<NotePath, NoteMeta>): NoteMeta[] => [...notes.values()].sort((a, b) => b.modified - a.modified));

/** Remembers the last answer while the notes, the settings and the day stay the same. */
export function lastOf<T>(make: (state: VaultState, day: string) => T): (state: VaultState, day?: string) => T {
  let known: { notes: unknown; settings: unknown; day: string; value: T } | null = null;
  return (state, day = '') => {
    if (known?.notes !== state.notes || known.settings !== state.settings || known.day !== day) known = { notes: state.notes, settings: state.settings, day, value: make(state, day) };
    return known.value;
  };
}

export const useNotes = (): Map<NotePath, NoteMeta> => useVault((state) => state.notes);
export const useNote = (path: NotePath | null | undefined): NoteMeta | undefined => useVault((state) => (path ? state.notes.get(path) : undefined));
export const useRecentNotes = (): NoteMeta[] => useVault((state) => byRecent(state.notes));
export const useGraph = (): Graph => useVault((state) => graphOf(state.notes));
export const useSettings = (): Settings => useVault((state) => state.settings);
export const useAreas = (): Area[] => useVault((state) => state.settings.areas);
export const useArea = (id: AreaId | null | undefined): Area | undefined => useVault((state) => state.settings.areas.find((area) => area.id === id));

/** Notes that still wait to be sorted. */
export const inboxNotes = (state: VaultState): NoteMeta[] =>
  byRecent(state.notes).filter((note) => inFolder(note.path, state.settings.folders.inbox));

/** Templates hold example tasks and links that should not count as real ones. */
export const isTemplate = (path: NotePath, settings: Settings): boolean => inFolder(path, settings.folders.templates);
