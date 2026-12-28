import { DAY_MINUTES, readTime } from '../times.ts';
import { stepNamed, type StepText } from '../routines.ts';

export type CheckIn = 'morning' | 'evening';

/** After so many minutes a morning is over, and nobody is asked about it any more. */
const MORNING = 4 * 60;

/** Which check-in is waiting at this minute of the day, and when to look again. Null means not before tomorrow. */
export function dueCheckIn(times: Record<CheckIn, string | null>, minutes: number, isDone: (kind: CheckIn) => boolean): { due: CheckIn | null; next: number | null } {
  const spans = (['evening', 'morning'] as const).flatMap((kind) => {
    const from = readTime(times[kind] ?? '');
    return from === null || isDone(kind) ? [] : { kind, from, to: kind === 'morning' ? Math.min(DAY_MINUTES, from + MORNING) : DAY_MINUTES };
  });
  const due = spans.find(({ from, to }) => minutes >= from && minutes < to);
  const changes = [...spans.map(({ from }) => from), ...(due ? [due.to] : [])].filter((at) => at > minutes && at < DAY_MINUTES);
  return { due: due?.kind ?? null, next: changes.length ? Math.min(...changes) : null };
}

const calm = (text: string): string => text.toLowerCase().replace(/[’‘]/g, "'").replace(/[.!?]+$/, '').trim();

/** "No", "nothing much" and "skip" are no answer worth writing down. */
export const isNothing = (text: string): boolean => /^(?:(?:no|nope|nah|none|nothing|not really|skip|next|pass|i don't know|don't know)(?:[\s,]+(?:it|that|one|this|really|much|special|today|thanks|thank you|for tomorrow|i don't think so|please))*)$/.test(calm(text));

const ALL = /^(?:(?:yes|yeah|yep|yup|sure|of course)\b(?:[\s,]+(?:i did|all of (?:it|them)|everything|all|both))?|(?:i did )?(?:all(?: of (?:it|them))?|everything|both)|i did)(?=$|[\s,]+(?:but|except|apart|besides|not)\b)/;
const NOT = /\b(?:not|no|didn't|haven't|skipped|missed|forgot|without|except|besides|apart from)\b/;

/**
 * Which steps somebody says they did, from an answer such as "all but the run" or "the run, but I skipped the shower".
 * Null when no step can be found in it.
 */
export function readDone<T extends StepText>(answer: string, steps: T[]): T[] | null {
  const text = calm(answer);
  if (isNothing(text) || /^none of (?:it|them)$/.test(text)) return [];
  const all = ALL.exec(text);
  if (all && all[0].length === text.length) return steps;
  const [did, left] = [new Set<T>(), new Set<T>()];
  // "All but the run" leaves one out, and so does every part after a "not", until a "but" turns it around.
  let isLeft = all !== null;
  for (const part of text.slice(all?.[0].length ?? 0).split(/(\bbut\b|\bexcept\b|\bapart from\b|\bbesides\b|[,;.]|\band\b)/)) {
    if (/^(?:except|apart from|besides)$/.test(part)) isLeft = true;
    else if (part === 'but') isLeft = all !== null;
    else if (NOT.test(part)) isLeft = true;
    else if (/\b(?:did|done|took|had|yes)\b/.test(part)) isLeft = false;
    const words = part.replace(NOT, ' ').replace(/\b(?:i|did|done|took|had|have|only|just|also|the|my|yes|yeah|today|it)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const step = words && stepNamed(steps, words);
    if (step) (isLeft ? left : did).add(step);
  }
  if (all) return left.size ? steps.filter((step) => !left.has(step)) : null;
  if (!did.size && !left.size) return null;
  return steps.filter((step) => did.has(step));
}
