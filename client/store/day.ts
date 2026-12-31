import { create } from 'zustand';
import type { Line, Part } from '../../shared/talk/briefing.ts';

/**
 * What Atlas says about the day, and which sentence it is at. Null means that it says nothing right now, and the view
 * shows everything. `lit` is the part somebody asked about.
 */
export const useDay = create<{ lines: Line[]; at: number | null; lit: Part | null }>()(() => ({ lines: [], at: null, lit: null }));

let timer = 0;
const after = (time: number, then: () => void): void => {
  clearTimeout(timer);
  timer = window.setTimeout(then, time);
};

/** Without a voice, each sentence stays as long as somebody needs to read it. */
const readingTime = (text: string): number => 900 + text.split(' ').length * 260;

/** Begins to go through the day. With a voice, `reached()` says when each sentence begins. */
export function goThrough(lines: Line[], hasVoice: boolean): void {
  clearTimeout(timer);
  useDay.setState({ lines, at: 0, lit: null });
  if (hasVoice) return;
  const next = (at: number): void => {
    if (at >= lines.length) return endDay();
    useDay.setState({ at });
    after(readingTime(lines[at]!.text), () => next(at + 1));
  };
  next(0);
}

/** The voice begins this sentence now. */
export function reached(text: string): void {
  const { lines, at } = useDay.getState();
  if (at === null) return;
  const next = lines.findIndex((line, i) => i >= at && line.text === text);
  if (next >= 0) useDay.setState({ at: next });
}

export function endDay(): void {
  if (useDay.getState().at === null) return;
  clearTimeout(timer);
  useDay.setState({ at: null });
}

/** Lights one part for a while, for an answer about it. */
export function light(part: Part): void {
  useDay.setState({ at: null, lit: part });
  after(9000, () => useDay.setState({ lit: null }));
}
