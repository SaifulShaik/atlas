import { create } from 'zustand';
import type { ClaudeStatus, Run, SkillMeta } from '../../shared/types.ts';
import { api, messageOf } from '../lib/api.ts';
import { ON_PHONE } from '../lib/phone.ts';

interface RunsState {
  /** Newest first. */
  runs: Run[];
  skills: SkillMeta[] | null;
  claude: ClaudeStatus | null;
  error: string | null;
}

export const useRuns = create<RunsState>()(() => ({ runs: [], skills: null, claude: null, error: null }));

export function putRun(run: Run): void {
  useRuns.setState(({ runs }) => ({
    runs: [run, ...runs.filter((other) => other.id !== run.id)].sort((a, b) => b.createdAt - a.createdAt),
  }));
}

export async function loadRuns(): Promise<void> {
  const runs = await api.runs().catch(() => []);
  useRuns.setState({ runs: runs.sort((a, b) => b.createdAt - a.createdAt) });
}

let listing: Promise<void> | null = null;

/** Only the skills, once. Asking how Claude Code is starts a program twice, and a picture of the skills does not need that. */
export function loadSkillList(force = false): Promise<void> {
  if (ON_PHONE) return Promise.resolve();
  if (listing && !force) return listing;
  const mine = api.skills().then((skills) => useRuns.setState({ skills }));
  mine.catch(() => {
    if (listing === mine) listing = null;
  });
  return (listing = mine);
}

let loading: Promise<void> | null = null;

/** Loads the skills and the state of Claude Code once. Call again with `force` after skills were installed. */
export function loadSkills(force = false): Promise<void> {
  if (ON_PHONE) return Promise.resolve();
  if (loading && !force) return loading;
  loading = Promise.all([api.claude(), loadSkillList(force)]).then(
    ([claude]) => useRuns.setState({ claude, error: null }),
    (error: unknown) => {
      loading = null;
      useRuns.setState({ error: messageOf(error) });
    },
  );
  return loading;
}

export const waitingRuns = (state: RunsState): Run[] => state.runs.filter((run) => run.status === 'waiting');
export const activeRuns = (state: RunsState): Run[] => state.runs.filter((run) => run.status === 'queued' || run.status === 'running');
