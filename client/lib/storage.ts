import { WORKSPACE } from './workspace.ts';

/** How the window looks. Everything else belongs to one workspace, so no name of a note shows up in another one. */
const SHARED = new Set(['theme', 'sidebar', 'side-panel']);

const nameOf = (key: string): string => (WORKSPACE && !SHARED.has(key) ? `atlas:${WORKSPACE}:${key}` : `atlas:${key}`);

/** Small preferences of this browser. Works, without remembering, when storage is blocked. */
export function load<T>(key: string, fallback: T): T {
  try {
    const saved = localStorage.getItem(nameOf(key));
    return saved === null ? fallback : (JSON.parse(saved) as T);
  } catch {
    return fallback;
  }
}

export function store(key: string, value: unknown): void {
  try {
    localStorage.setItem(nameOf(key), JSON.stringify(value));
  } catch {
    // Nothing to do: the preference just is not remembered.
  }
}

/**
 * Before there were workspaces, everything had a short name. The first workspace that opens after the update takes
 * it over, with text that was never saved. The sample company does not.
 */
function takeOver(): void {
  if (!WORKSPACE || WORKSPACE === 'demo') return;
  try {
    for (const old of Object.keys(localStorage)) {
      const key = /^atlas:([\w-]+)$/.exec(old)?.[1];
      if (!key || SHARED.has(key)) continue;
      if (localStorage.getItem(nameOf(key)) === null) localStorage.setItem(nameOf(key), localStorage.getItem(old)!);
      localStorage.removeItem(old);
    }
  } catch {
    // Storage is blocked or full. What is there stays there.
  }
}
takeOver();
