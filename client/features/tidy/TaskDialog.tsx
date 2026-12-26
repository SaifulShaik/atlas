import { CalendarDays, FileText } from 'lucide-react';
import { useState } from 'react';
import { readTask, type NewTask } from '../../../shared/tidy.ts';
import { titleOf } from '../../../shared/paths.ts';
import type { NoteMeta, NotePath } from '../../../shared/types.ts';
import { dueLabel } from '../../lib/time.ts';
import { useToday } from '../../lib/useToday.ts';
import { Button, DayMenu, Dialog, TextField } from '../../ui/index.ts';
import { NotePicker } from './NotePicker.tsx';
import css from './sort.module.css';

/** Makes a task out of a note: what to do, which day, and where to keep it. */
export function TaskDialog({ note, onSave, onClose }: { note: NoteMeta; onSave: (task: NewTask, into: NotePath | null) => void; onClose: () => void }) {
  const now = useToday();
  const [text, setText] = useState(note.title);
  /** Undefined until a day was picked by hand. Until then it follows the words. */
  const [day, setDay] = useState<string | null | undefined>(undefined);
  const [into, setInto] = useState<NotePath | null>(null);
  const [choosing, setChoosing] = useState(false);
  const read = readTask(text, now);
  const task = { ...read, text: day === undefined ? read.text : text.trim(), due: day === undefined ? read.due : day };

  if (choosing) {
    return (
      <NotePicker
        title="Add the task to"
        except={note.path}
        onClose={() => setChoosing(false)}
        onPick={(path) => {
          setInto(path);
          setChoosing(false);
        }}
      />
    );
  }
  return (
    <Dialog label="Turn into a task" onClose={onClose} high>
      <form
        className={css.taskForm}
        onSubmit={(event) => {
          event.preventDefault();
          if (task.text) onSave(task, into);
        }}
      >
        <h2>Turn into a task</h2>
        <TextField label="What to do" value={text} autoFocus onFocus={(event) => event.target.select()} onChange={(event) => setText(event.target.value)} hint={note.words > 0 && note.excerpt !== note.title ? 'The rest of the note goes below the task.' : undefined} />
        <div className={css.taskRow}>
          <DayMenu label="When" due={task.due} onPick={setDay}>
            <Button icon={CalendarDays}>{task.due ? dueLabel(task.due, now) : 'No date'}</Button>
          </DayMenu>
          <Button icon={FileText} onClick={() => setChoosing(true)}>
            {into ? titleOf(into) : "Today's note"}
          </Button>
        </div>
        <div className={css.taskEnd}>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" disabled={!task.text}>
            Add the task
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
