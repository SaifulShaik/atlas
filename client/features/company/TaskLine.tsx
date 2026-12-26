import type { Task } from '../../../shared/types.ts';
import { cx } from '../../lib/cx.ts';
import { dueLabel } from '../../lib/time.ts';
import { changeTask } from '../../store/actions.ts';
import { toast } from '../../store/ui.ts';
import { Check, NoteLink } from '../../ui/index.ts';
import css from './company.module.css';

export function Due({ day, today }: { day: string; today: string }) {
  return <span className={cx(css.due, day < today && css.late)}>{dueLabel(day, today)}</span>;
}

interface TaskLineProps {
  task: Task;
  today: string;
  /** Set-up steps stay in their list when they are done, so a second click takes it back. */
  stays?: boolean;
}

/** A task that can be ticked. Its text leads to the line in the note. */
export function TaskLine({ task, today, stays }: TaskLineProps) {
  const tick = async (box: HTMLInputElement): Promise<void> => {
    const row = box.closest('li');
    const near = [row?.nextElementSibling, row?.previousElementSibling].map((item) => item?.querySelector('input'));
    const done = !task.done;
    if (!(await changeTask(task, { done })) || stays) return;
    toast(`Done: ${task.text}`, { action: { label: 'Undo', run: () => changeTask(task, { done: false }) } });
    // The row is gone now, so the keyboard goes on with the next one.
    if (document.activeElement === document.body || document.activeElement === box) near.find((item) => item)?.focus();
  };
  return (
    <li className={cx(css.task, task.done && css.ticked)}>
      <Check label={`Done: ${task.text}`} checked={task.done} onChange={(event) => void tick(event.currentTarget)} />
      <NoteLink path={task.path} line={task.line}>
        {task.text}
      </NoteLink>
      {task.due && !task.done && <Due day={task.due} today={today} />}
    </li>
  );
}
