import { create } from 'zustand';
import type { NotePath } from '../../shared/types.ts';

/** What a conversation is doing right now. Resting means that nothing listens and nothing speaks. */
export type TalkState = 'resting' | 'listening' | 'thinking' | 'speaking';

/**
 * The one place that says how a conversation goes, for whoever wants to show it. `level` is how loud the voice is,
 * from 0 to 1 and already smoothed. It only changes while somebody speaks, at most ten times a second. `landed` are
 * the notes in which something was just saved, a new list each time.
 */
export const useTalkState = create<{ state: TalkState; level: number; landed: readonly NotePath[] }>()(() => ({ state: 'resting', level: 0, landed: [] }));

/** Between two levels, in milliseconds. */
const PACE = 95;
let last = 0;

export function setTalkState(state: TalkState): void {
  if (useTalkState.getState().state === state) return;
  last = 0;
  useTalkState.setState({ state, level: 0 });
}

/** Takes a raw level. While nothing listens or speaks there is none. */
export function setTalkLevel(raw: number, now = performance.now()): void {
  const { state, level } = useTalkState.getState();
  if ((state !== 'listening' && state !== 'speaking') || now - last < PACE || !Number.isFinite(raw)) return;
  last = now;
  const wanted = Math.min(1, Math.max(0, raw));
  // Up quickly and down slowly, the way a voice sounds.
  const next = level + (wanted - level) * (wanted > level ? 0.6 : 0.3);
  const calm = next < 0.01 ? 0 : Math.round(next * 100) / 100;
  if (calm !== level) useTalkState.setState({ level: calm });
}

/** Tells where the things that were just saved are. An empty list ends the showing. */
export const setLanded = (landed: readonly NotePath[]): void => useTalkState.setState({ landed: [...new Set(landed)] });
