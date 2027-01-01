import nodePath from 'node:path';
import { addDays, isDay, toDay } from '../../shared/dates.ts';
import { NOTHING, sum, total, type Tokens, type UsageLog, type Used, type UsedDay, type UseKind } from '../../shared/talk/usage.ts';
import { configDir, getPrivate, putPrivate } from '../config.ts';

/** Numbers only, by day, for all workspaces of this computer. No words are kept here. */
const file = (): string => nodePath.join(configDir(), 'talk-usage.json');
const KEPT = 400;

const number = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0);
const used = (value: unknown): Used => {
  const from = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return { times: number(from.times), fresh: number(from.fresh), again: number(from.again), wrote: number(from.wrote) };
};

export async function readUsage(): Promise<UsageLog> {
  const days = Object.entries((await getPrivate(file())) ?? {}).filter(([day]) => isDay(day));
  return Object.fromEntries(days.map(([day, value]) => [day, { talk: used((value as Record<string, unknown> | null)?.talk), jobs: used((value as Record<string, unknown> | null)?.jobs), free: number((value as Record<string, unknown> | null)?.free) }]));
}

/** One write after the other. */
let writing: Promise<unknown> = Promise.resolve();

/** Adds what one answer or one job took. A number that cannot be written is no reason to stop talking. */
export const countUsage = (kind: UseKind, tokens: Tokens, now = new Date()): Promise<void> => (total(tokens) ? change((before) => ({ ...before, [kind]: sum(before[kind], { ...tokens, times: 1 }) }), now) : Promise.resolve());
/** One answer that needed no Claude. */
export const countFree = (now = new Date()): Promise<void> => change((before) => ({ ...before, free: before.free + 1 }), now);

function change(next: (before: UsedDay) => UsedDay, now: Date): Promise<void> {
  const work = writing.then(async () => {
    const day = toDay(now);
    const oldest = addDays(day, -KEPT);
    const log = Object.fromEntries(Object.entries(await readUsage()).filter(([one]) => one >= oldest));
    const before = log[day] ?? { talk: NOTHING, jobs: NOTHING, free: 0 };
    await putPrivate(file(), { ...log, [day]: next(before) });
  });
  writing = work.catch(() => {});
  return writing as Promise<void>;
}
