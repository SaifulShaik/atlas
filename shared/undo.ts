/**
 * Takes one change out of a text that has changed again since. `before` and `after` are the text around that change.
 * Null when what it wrote is not there any more as it was, or is there twice.
 */
export function takeBack(now: string, before: string, after: string): string | null {
  if (now === after) return before;
  const [old, made, lines] = [before, after, now].map((text) => text.split('\n')) as [string[], string[], string[]];
  let start = 0;
  while (start < old.length && start < made.length && old[start] === made[start]) start++;
  let end = 0;
  while (end < old.length - start && end < made.length - start && old.at(-1 - end) === made.at(-1 - end)) end++;
  const wrote = made.slice(start, made.length - end);
  // Without any words of its own, nobody can say which lines it wrote.
  if (!wrote.some((line) => /[\p{L}\p{N}]/u.test(line))) return null;
  const places = lines.flatMap((_, at) => (wrote.every((line, i) => lines[at + i] === line) ? at : []));
  return places.length === 1 ? lines.toSpliced(places[0]!, wrote.length, ...old.slice(start, old.length - end)).join('\n') : null;
}
