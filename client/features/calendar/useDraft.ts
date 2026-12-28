import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import type { Move } from '../../../shared/events.ts';
import { addDays, daysBetween } from '../../../shared/dates.ts';
import type { Thing } from '../../../shared/schedule.ts';
import { DAY_MINUTES } from '../../../shared/times.ts';

/** Moves go in steps of a quarter of an hour. */
export const STEP = 15;
/** So many pixels are a shaky click and no drag. */
const SHAKE = 4;

export interface Draft extends Move {
  thing: Thing;
  /** Saving it. */
  busy?: boolean;
}

const snap = (minutes: number): number => Math.round(minutes / STEP) * STEP;
const within = (value: number, least: number, most: number): number => Math.min(most, Math.max(least, value));
const lengthOf = ({ start, end }: Thing): number | null => (start === null || end === null ? null : end - start);
const draftOf = (thing: Thing): Draft => ({ thing, day: thing.day, start: thing.start, length: lengthOf(thing) });
const isSame = ({ thing, day, start, length }: Draft): boolean => day === thing.day && start === thing.start && length === lengthOf(thing);

/** A step belongs to all its days, so it moves only up and down. */
const staysOnDay = ({ kind }: Thing): boolean => kind === 'step';

/**
 * Moving and lengthening things in the grid, by pointer and by keyboard. What is moved shows its new place at once,
 * and the notes change when it is let go. `save` gives back when it is done, also when somebody said no.
 */
export function useDraft(grid: RefObject<HTMLElement | null>, days: string[], save: (draft: Draft) => Promise<unknown>) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const latest = useRef(draft);
  const stop = useRef<(() => void) | null>(null);
  /** A drag ends with a click, which must not open anything. */
  const dragged = useRef(false);
  const set = (next: Draft | null): void => {
    latest.current = next;
    setDraft(next);
  };
  useEffect(() => () => stop.current?.(), []);

  const commit = async (): Promise<void> => {
    const now = latest.current;
    if (!now || now.busy) return;
    if (isSame(now)) return set(null);
    set({ ...now, busy: true });
    await save(now).finally(() => set(null));
  };

  const grab = (event: PointerEvent<HTMLElement>, thing: Thing, how: 'move' | 'stretch'): void => {
    dragged.current = false;
    // A finger scrolls. It opens the form to change a time.
    if (event.button !== 0 || event.pointerType === 'touch' || thing.start === null || latest.current?.busy) return;
    event.stopPropagation();
    const columns = [...grid.current!.querySelectorAll<HTMLElement>('[data-day]')];
    const columnAt = (x: number): number => within(columns.findLastIndex((column) => column.getBoundingClientRect().left <= x), 0, columns.length - 1);
    const minuteAt = (y: number): number => {
      const box = columns[0]!.getBoundingClientRect();
      return ((y - box.top) / box.height) * DAY_MINUTES;
    };
    const from = { x: event.clientX, y: event.clientY, minute: minuteAt(event.clientY), column: columnAt(event.clientX) };
    const begin = draftOf(thing);
    const move = (to: globalThis.PointerEvent): void => {
      if (!dragged.current && Math.hypot(to.clientX - from.x, to.clientY - from.y) < SHAKE) return;
      dragged.current = true;
      const by = snap(minuteAt(to.clientY) - from.minute);
      if (how === 'stretch') return set({ ...begin, length: within((begin.length ?? 0) + by, STEP, DAY_MINUTES - STEP) });
      set({ ...begin, day: staysOnDay(thing) ? thing.day : addDays(thing.day, columnAt(to.clientX) - from.column), start: within(thing.start! + by, 0, DAY_MINUTES - STEP) });
    };
    const end = (): void => {
      stop.current?.();
      void commit();
    };
    const cancel = (): void => {
      stop.current?.();
      set(null);
    };
    const onKey = (key: globalThis.KeyboardEvent): void => {
      if (key.key !== 'Escape') return;
      key.preventDefault();
      cancel();
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', cancel);
    addEventListener('keydown', onKey, true);
    stop.current = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', cancel);
      removeEventListener('keydown', onKey, true);
      stop.current = null;
    };
  };

  /** Arrows move, with Shift the up and down arrows change the length. Enter saves, Escape puts it back. */
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, thing: Thing): void => {
    if (event.metaKey || event.ctrlKey || event.altKey || thing.start === null || latest.current?.busy) return;
    const own = latest.current?.thing.key === thing.key ? latest.current : null;
    const now = own ?? draftOf(thing);
    if (own && (event.key === 'Enter' || event.key === 'Escape')) {
      event.preventDefault();
      if (event.key === 'Enter') void commit();
      else set(null);
      return;
    }
    const down = { ArrowUp: -STEP, ArrowDown: STEP }[event.key];
    const across = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (down !== undefined && event.shiftKey) set({ ...now, length: within((now.length ?? 0) + down, STEP, DAY_MINUTES - STEP) });
    else if (down !== undefined) set({ ...now, start: within(now.start! + down, 0, DAY_MINUTES - STEP) });
    else if (across !== undefined && !event.shiftKey && !staysOnDay(thing)) {
      const day = addDays(now.day, across);
      if (days.includes(day)) set({ ...now, day });
    } else return;
    event.preventDefault();
  };

  /** Leaving a thing that was moved by keyboard saves it. In another column it is a new element, which gets the focus back. */
  const onBlur = (thing: Thing): void => {
    if (stop.current) return;
    setTimeout(() => {
      const still = document.activeElement?.closest<HTMLElement>('[data-thing]')?.dataset.thing === thing.key;
      if (!still && latest.current?.thing.key === thing.key) void commit();
    });
  };

  const place = draft && `${draft.thing.key} ${draft.day}`;
  useEffect(() => {
    if (!draft || stop.current) return;
    const now = [...grid.current!.querySelectorAll<HTMLElement>('[data-thing]')].find((one) => one.dataset.thing === draft.thing.key);
    if (now && !now.contains(document.activeElement)) now.querySelector<HTMLElement>('[data-open]')?.focus({ preventScroll: true });
  }, [place]);

  return { draft, grab, onKeyDown, onBlur, wasDragged: (): boolean => dragged.current };
}

export type DraftTools = ReturnType<typeof useDraft>;

/** The things of a day with the one that is being moved at its new place. */
export function withDraft(things: Thing[], day: string, draft: Draft | null): Thing[] {
  if (!draft) return things;
  const { thing, start, length } = draft;
  const moved = { ...thing, day: draft.day, start, end: length === null ? null : start! + length } as Thing;
  const covers = moved.day === day || (daysBetween(moved.day, day) === 1 && (moved.end ?? 0) > DAY_MINUTES);
  return [...things.filter(({ key }) => key !== thing.key), ...(covers ? [moved] : [])];
}
