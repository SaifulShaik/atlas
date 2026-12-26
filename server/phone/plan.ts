import type { Wanted } from './wanted.ts';

/** A reminder of Atlas that is in the list on the Mac. */
export interface Found {
  key: string;
  done: boolean;
}

export interface Plan {
  /** To add, or to change when it is there already. */
  put: Wanted[];
  /** Keys to take away. */
  remove: string[];
  /** What Atlas has put into the list, with a stamp of what it said. */
  known: Record<string, string>;
}

/**
 * Compares what should be in the list with what is there. Somebody else uses that list too, on the phone:
 *
 *  - What was ticked stays as it is and does not come back.
 *  - What was deleted does not come back either.
 *  - A new time or name given on the phone stays, until the note itself changes.
 */
export function planReminders(wanted: Wanted[], found: Found[], known: Record<string, string>, stampOf: (one: Wanted) => string): Plan {
  const there = new Map(found.map(({ key, done }) => [key, done]));
  const put = wanted.filter((one) => {
    const done = there.get(one.key);
    if (done === undefined) return !(one.key in known);
    return !done && known[one.key] !== stampOf(one);
  });
  const keep = new Set(wanted.map(({ key }) => key));
  return {
    put,
    remove: found.filter(({ key, done }) => !done && !keep.has(key)).map(({ key }) => key),
    known: Object.fromEntries(wanted.map((one) => [one.key, stampOf(one)])),
  };
}
