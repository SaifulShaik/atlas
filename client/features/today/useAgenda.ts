import { useMemo, useState } from 'react';
import { makeAgenda, type Agenda, type AgendaTask } from '../../../shared/tidy.ts';
import type { AreaId, Task } from '../../../shared/types.ts';
import { dueLabel } from '../../lib/time.ts';
import { changeTask } from '../../store/actions.ts';
import { dismissToast, toast } from '../../store/ui.ts';
import { isTemplate, useNotes, useSettings } from '../../store/vault.ts';

/** How long a ticked task stays in its place, so people see what they did. */
const STAY = 900;

/** Finds a task again after its note changed and lines moved. */
const same = (a: Task, b: Task): boolean => a.path === b.path && a.text === b.text;

let shown = 0;
/** One message at a time: ticking five tasks should not pile up five of them. */
function say(message: string, undo: () => unknown): void {
  dismissToast(shown);
  shown = toast(message, { action: { label: 'Undo', run: undo } });
}

export interface TaskActions {
  ticked: ReadonlySet<string>;
  tick: (task: AgendaTask, done: boolean) => void;
  setDay: (task: AgendaTask, due: string | null) => void;
}

const keyOf = ({ path, text }: Task): string => `${path}\n${text}`;

export function useAgenda(now: string, area: AreaId | null): { agenda: Agenda; open: number } & TaskActions {
  const notes = useNotes();
  const settings = useSettings();
  /** Tasks that were ticked a moment ago, in the place they had. */
  const [staying, setStaying] = useState<{ task: AgendaTask; group: keyof Agenda['groups'] }[]>([]);

  const { agenda, open } = useMemo(() => {
    const all = makeAgenda(notes.values(), now, (path) => isTemplate(path, settings));
    const mine = (task: AgendaTask): boolean => area === null || task.area === area;
    const groups = Object.fromEntries(Object.entries(all.groups).map(([name, tasks]) => [name, tasks.filter(mine)])) as Agenda['groups'];
    return { agenda: { groups, done: all.done.filter(mine) }, open: Object.values(all.groups).reduce((sum, tasks) => sum + tasks.length, 0) };
  }, [notes, settings, now, area]);

  const withStaying = useMemo((): Agenda => {
    if (!staying.length) return agenda;
    const groups = { ...agenda.groups };
    for (const { task, group } of staying) {
      if (groups[group].some((other) => same(other, task))) continue;
      const list = [...groups[group]];
      const at = list.findIndex((other) => (other.due ?? '') > (task.due ?? '') || (other.due === task.due && other.path === task.path && other.line > task.line));
      list.splice(at < 0 ? list.length : at, 0, task);
      groups[group] = list;
    }
    return { groups, done: agenda.done.filter((task) => !staying.some((one) => same(one.task, task))) };
  }, [agenda, staying]);

  const groupOf = (task: AgendaTask): keyof Agenda['groups'] =>
    (Object.keys(agenda.groups) as (keyof Agenda['groups'])[]).find((name) => agenda.groups[name].some((other) => same(other, task))) ?? 'today';
  const release = (task: AgendaTask): void => setStaying((old) => old.filter((one) => !same(one.task, task)));

  return {
    agenda: withStaying,
    open,
    ticked: new Set(staying.map(({ task }) => keyOf(task))),
    tick: (task, done) => {
      if (done) setStaying((old) => [...old, { task, group: groupOf(task) }]);
      else release(task);
      void changeTask(task, { done }).then((worked) => {
        if (!worked) return release(task);
        if (!done) return;
        setTimeout(() => release(task), STAY);
        say(`Done: "${task.text}".`, () => {
          release(task);
          void changeTask(task, { done: false });
        });
      });
    },
    setDay: (task, due) =>
      void changeTask(task, { due }).then((worked) => {
        if (worked) say(due ? `"${task.text}" is due ${dueLabel(due, now)}.` : `"${task.text}" has no date now.`, () => changeTask(task, { due: task.due }));
      }),
  };
}

export const isTicked = (ticked: ReadonlySet<string>, task: Task): boolean => ticked.has(keyOf(task));
