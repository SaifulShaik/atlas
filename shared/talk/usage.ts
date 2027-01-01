import { addDays } from '../dates.ts';

/** Tokens as Claude Code counts them. */
export interface Tokens {
  /** What Claude read for the first time. */
  fresh: number;
  /** What it read again. This costs much less. */
  again: number;
  /** What it wrote. */
  wrote: number;
}
export interface Used extends Tokens {
  /** Answers, or jobs. */
  times: number;
}
export type UseKind = 'talk' | 'jobs';
export interface UsedDay extends Record<UseKind, Used> {
  /** Answers that needed no Claude. */
  free: number;
}
/** By day. */
export type UsageLog = Record<string, UsedDay>;

export const NOTHING: Used = { times: 0, fresh: 0, again: 0, wrote: 0 };
export const sum = (a: Used, b: Used): Used => ({ times: a.times + b.times, fresh: a.fresh + b.fresh, again: a.again + b.again, wrote: a.wrote + b.wrote });
export const total = ({ fresh, again, wrote }: Tokens): number => fresh + again + wrote;

/** Everything since a day, that day included. */
export const since = (log: UsageLog, from: string): UsedDay =>
  Object.entries(log).filter(([day]) => day >= from).reduce<UsedDay>((all, [, { talk, jobs, free }]) => ({ talk: sum(all.talk, talk), jobs: sum(all.jobs, jobs), free: all.free + free }), { talk: NOTHING, jobs: NOTHING, free: 0 });

/** What the answers without Claude would have taken, if each were like the others. Null while there is nothing to compare with. */
export const saved = ({ talk, free }: UsedDay): number | null => (talk.times && free ? Math.round((total(talk) / talk.times) * free) : null);

export const spans = (today: string): { name: string; from: string }[] => [
  { name: 'Today', from: today },
  { name: 'Last 7 days', from: addDays(today, -6) },
  { name: 'Last 30 days', from: addDays(today, -29) },
  { name: 'Since Atlas counts', from: '' },
];

const count = (tokens: number): string => (tokens < 1000 ? String(tokens) : tokens < 999_500 ? `${Math.round(tokens / 1000)} thousand` : `${(tokens / 1e6).toFixed(1)} million`);

/** For the ear. */
export function sayUsage(log: UsageLog, today: string): string {
  const [day, week] = [since(log, today), since(log, addDays(today, -6))];
  const of = ({ talk, jobs }: UsedDay): number => total(talk) + total(jobs);
  const answers = (one: UsedDay): number => one.talk.times + one.jobs.times + one.free;
  const without = week.free ? ` I answered ${week.free} of ${answers(week)} things this week without Claude${saved(week) ? `, which saved about ${count(saved(week)!)} tokens` : ''}.` : '';
  if (!of(week)) return `You haven't used any tokens with me in the last seven days.${without}`;
  const jobs = total(day.jobs);
  return `Today you've used ${of(day) ? `about ${count(of(day))}` : 'no'} tokens with me${jobs ? `, ${count(jobs)} of them for jobs in the browser` : ''}. In the last seven days it's ${count(of(week))}.${without}`;
}
