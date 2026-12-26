import type { NotePath, Run } from '../../../shared/types.ts';
import { titleOf } from '../../../shared/paths.ts';
import { go } from '../../app/router.ts';
import { api, messageOf } from '../../lib/api.ts';
import { plural } from '../../lib/words.ts';
import { attempt } from '../../store/actions.ts';
import { putRun } from '../../store/runs.ts';
import { toast } from '../../store/ui.ts';
import { runTitle } from './draft.ts';

/** Takes a decision back and shows the draft again. */
export async function undo(run: Run): Promise<void> {
  const back = await attempt(() => api.undoRun(run.id));
  if (!back) return;
  putRun(back);
  go({ view: 'review', id: back.id });
}

/** Saves the draft. Returns null when that worked, otherwise what the founder has to know. */
export async function approve(run: Run, path: NotePath, content: string): Promise<string | null> {
  try {
    const saved = await api.approveRun(run.id, { path, content });
    putRun(saved);
    const target = saved.savedPath!;
    toast(run.mode === 'edit' ? `Changed "${titleOf(target)}".` : `Saved "${titleOf(target)}".`, { action: { label: 'Undo', run: () => undo(saved) } });
    return null;
  } catch (error) {
    return messageOf(error);
  }
}

/** Saves the chosen summaries of a source. Returns null when that worked. */
export async function saveLearned(run: Run, notes: string[]): Promise<string | null> {
  try {
    const saved = await api.approveRun(run.id, { notes });
    putRun(saved);
    toast(`Saved ${plural(notes.length, 'summary', 'summaries')}.`, { action: { label: 'Undo', run: () => undo(saved) } });
    return null;
  } catch (error) {
    return messageOf(error);
  }
}

export async function discard(run: Run): Promise<boolean> {
  const done = await attempt(() => api.rejectRun(run.id));
  if (!done) return false;
  putRun(done);
  toast(`Discarded "${runTitle(done)}".`, { action: { label: 'Undo', run: () => undo(done) } });
  return true;
}

export async function askForChanges(run: Run, instruction: string): Promise<boolean> {
  const next = await attempt(() => api.startRun({ skillId: run.skillId, notePath: run.notePath, mode: run.mode, instruction, revises: run.id }));
  if (!next) return false;
  putRun(next);
  go({ view: 'review', id: next.id });
  return true;
}

/** Starts a failed run again with the same input. */
export async function tryAgain(run: Run): Promise<void> {
  const { skillId, notePath, instruction, mode, revises, ask, learn } = run;
  const again = ask && { ...ask, carry: ask.carried.length > 0 };
  const next = await attempt(() => (learn ? api.learn(learn.source, learn.most) : api.startRun({ skillId, notePath, instruction, mode, ask: again, ...(revises ? { revises } : {}) })));
  if (!next) return;
  putRun(next);
  go({ view: 'review', id: next.id });
}

export async function stop(run: Run): Promise<void> {
  const stopped = await attempt(() => api.stopRun(run.id));
  if (stopped) putRun(stopped);
}
