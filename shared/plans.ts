import type { NoteMeta, Settings, Task } from './types.ts';
import { addDays, fromDay } from './dates.ts';
import { dayOf, isOfType } from './records.ts';

/** A marketing plan is a note with this type. Its tasks have dates, so they show up in Today like any others. */
export const PLAN_TYPE = 'marketing-plan';

export type PlanSpan = 'week' | 'month';

/** Days a plan covers. A month is four whole weeks, so that every week has the same room for work. */
export const PLAN_DAYS: Record<PlanSpan, number> = { week: 7, month: 28 };

/** The way from "never heard of it" to "stays", in the order it happens. */
export const STAGES = [
  { id: 'notice', title: 'Get noticed' },
  { id: 'interest', title: 'Get interest' },
  { id: 'yes', title: 'Get a yes' },
  { id: 'keep', title: 'Keep them' },
] as const;

export type StageId = (typeof STAGES)[number]['id'];

export const MAX_HOURS = 60;

/** The last day of a plan that begins on `start`. */
export const planEnd = (start: string, span: PlanSpan): string => addDays(start, PLAN_DAYS[span] - 1);

/** Today on a Monday, otherwise the next one. */
export const nextMonday = (today: string): string => addDays(today, (8 - fromDay(today).getDay()) % 7);
