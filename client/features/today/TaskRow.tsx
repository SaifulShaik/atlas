import { CalendarDays, Flag } from 'lucide-react';
import { useState } from 'react';
import type { AgendaTask } from '../../../shared/tidy.ts';
import { plainText } from '../../../shared/parse.ts';
import { cx } from '../../lib/cx.ts';
import { dueLabel } from '../../lib/time.ts';
import { AreaDot, Check, DayMenu, NoteLink } from '../../ui/index.ts';
import css from './today.module.css';

interface TaskRowProps {
  task: AgendaTask;
  now: string;
  /** Ticked a moment ago, so it still stands here. */
  ticked: boolean;
  /** Only one row at a time takes the Tab key. Arrows move between rows. */
  current: boolean;
  /** Today's tasks do not need to say so again. */
  hideDay?: boolean;
  onTick: (done: boolean) => void;
  onDay: (day: string | null) => void;
  onFocus: () => void;
}

export function TaskRow({ task, now, ticked, current, hideDay, onTick, onDay, onFocus }: TaskRowProps) {
  // Follows the click at once. The file follows a moment later.
  const [moving, setMoving] = useState(false);
  const text = plainText(task.text) || 'A task without words';
  const late = !!task.due && task.due < now;
  const done = ticked || task.done;
  return (
    <li className={cx(css.task, done && css.ticked, moving && css.moving)} data-task={task.id} onFocus={onFocus}>
      <Check label={`${text}, ${task.note}${task.due ? `, ${dueLabel(task.due, now)}` : ''}`} checked={done} tabIndex={current ? 0 : -1} onChange={(event) => onTick(event.target.checked)} />
      <NoteLink path={task.path} line={task.line} className={css.text} tabIndex={-1}>
        {task.high && !done && <Flag size={14} strokeWidth={2} role="img" aria-label="Important" className={css.high} />}
        {text}
      </NoteLink>
      <span className={css.from}>
        <AreaDot id={task.area} />
        <span className="truncate">{task.note}</span>
      </span>
      {!done && (
        <DayMenu
          label="Move to"
          due={task.due}
          align="end"
          onPick={(day) => {
            if (day === task.due) return;
            setMoving(true);
            onDay(day);
            setTimeout(() => setMoving(false), 1000);
          }}
        >
          <button type="button" tabIndex={-1} data-day className={cx(css.day, late && css.late, hideDay && css.quietDay)} aria-label={`${task.due ? `Due ${dueLabel(task.due, now)}` : 'No date'}. Change the day`}>
            {hideDay || !task.due ? <CalendarDays size={15} strokeWidth={1.75} aria-hidden /> : dueLabel(task.due, now)}
          </button>
        </DayMenu>
      )}
    </li>
  );
}
