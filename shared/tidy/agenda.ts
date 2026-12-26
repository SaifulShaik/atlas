import type { AreaId, NoteMeta, NotePath, Task } from '../types.ts';
import { addDays } from '../dates.ts';

export interface AgendaTask extends Task {
  area: AreaId | null;
  note: string;
}

export type AgendaGroup = 'late' | 'today' | 'week' | 'later' | 'someday';

export interface Agenda {
  groups: Record<AgendaGroup, AgendaTask[]>;
  /** Ticked today. */
  done: AgendaTask[];
}

/** The last day that counts as "this week": a week from today, so Monday is already in sight on Friday. */
export const weekEnd = (today: string): string => addDays(today, 6);

/** Sorts the tasks of every note by when they are due. */
export function makeAgenda(notes: Iterable<NoteMeta>, today: string, skip: (path: NotePath) => boolean): Agenda {
  const agenda: Agenda = { groups: { late: [], today: [], week: [], later: [], someday: [] }, done: [] };
  const end = weekEnd(today);
  for (const { path, title, area, tasks } of notes) {
    if (!tasks.length || skip(path)) continue;
    for (const task of tasks) {
      const item = { ...task, area, note: title };
      if (task.done) {
        if (task.doneOn === today) agenda.done.push(item);
      } else agenda.groups[!task.due ? 'someday' : task.due < today ? 'late' : task.due === today ? 'today' : task.due <= end ? 'week' : 'later'].push(item);
    }
  }
  const byDay = (a: AgendaTask, b: AgendaTask): number => (a.due ?? '').localeCompare(b.due ?? '') || Number(b.high) - Number(a.high) || a.note.localeCompare(b.note) || a.line - b.line;
  for (const list of [...Object.values(agenda.groups), agenda.done]) list.sort(byDay);
  // Among late tasks the important ones come first, then yesterday's. What has waited for weeks can wait below them.
  agenda.groups.late.sort((a, b) => Number(b.high) - Number(a.high) || b.due!.localeCompare(a.due!) || byDay(a, b));
  return agenda;
}
