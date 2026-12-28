import { useState } from 'react';
import { daysText, WEEK, type Weekday } from '../../../shared/repeats.ts';
import type { Routine } from '../../../shared/routines.ts';
import { copyRoutineDay } from '../../store/calendar.ts';
import { tell } from '../../store/tidy.ts';
import { Button, Dialog, Select } from '../../ui/index.ts';
import { DaysField, LONG } from './DaysField.tsx';
import css from './forms.module.css';

/** What is done on one day is done on others too. */
export function CopyDay({ routine, onClose }: { routine: Routine; onClose: () => void }) {
  const [from, setFrom] = useState<Weekday>(1);
  const [to, setTo] = useState<Weekday[]>([]);
  const others = to.filter((day) => day !== from);
  return (
    <Dialog label="Copy a day" onClose={onClose}>
      <form
        className={css.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (!others.length) return;
          onClose();
          void tell(copyRoutineDay(routine, from, others, daysText(others)));
        }}
      >
        <h2>Copy a day</h2>
        <p>Every step of that day is then also done on the others. What they have already stays.</p>
        <Select label="From" autoFocus value={from} onChange={(event) => setFrom(Number(event.target.value))}>
          {WEEK.map((day) => (
            <option key={day} value={day}>
              {LONG[day]}
            </option>
          ))}
        </Select>
        <DaysField label="To" days={to} onChange={setTo} />
        <div className={css.end}>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" disabled={!others.length}>
            Copy
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
