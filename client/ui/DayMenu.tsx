import { useState, type ComponentProps } from 'react';
import { addDays, isDay } from '../../shared/dates.ts';
import { today, weekStart } from '../lib/time.ts';
import { Button } from './Button.tsx';
import { Dialog } from './Dialog.tsx';
import css from './dialog.module.css';
import { TextField } from './Fields.tsx';
import { Menu } from './Menu.tsx';

interface DayMenuProps extends Pick<ComponentProps<typeof Menu>, 'children' | 'align' | 'side'> {
  label: string;
  due: string | null;
  onPick: (day: string | null) => void;
}

/** Quick choices for a day. The child is the button that opens them. */
export function DayMenu({ label, due, onPick, ...menu }: DayMenuProps) {
  const [picking, setPicking] = useState(false);
  const now = today();
  const choice = (name: string, day: string | null) => ({ label: name, checked: due === day, run: () => onPick(day) });
  return (
    <>
      <Menu
        label={label}
        {...menu}
        entries={[
          choice('Today', now),
          choice('Tomorrow', addDays(now, 1)),
          choice('Next Monday', addDays(weekStart(now), 7)),
          { label: 'Pick a day…', run: () => setPicking(true) },
          '-',
          choice('No date', null),
        ]}
      />
      {picking && (
        <PickDay
          start={due ?? now}
          onClose={() => setPicking(false)}
          onPick={(day) => {
            setPicking(false);
            onPick(day);
          }}
        />
      )}
    </>
  );
}

function PickDay({ start, onPick, onClose }: { start: string; onPick: (day: string) => void; onClose: () => void }) {
  const [day, setDay] = useState(start);
  const [tried, setTried] = useState(false);
  const problem = isDay(day) ? null : 'Choose a full date.';
  return (
    <Dialog label="Pick a day" onClose={onClose}>
      <form
        className={css.body}
        onSubmit={(event) => {
          event.preventDefault();
          if (problem) setTried(true);
          else onPick(day);
        }}
      >
        <h2>Pick a day</h2>
        <TextField type="date" label="Day" value={day} error={tried ? problem : null} autoFocus onChange={(event) => setDay(event.target.value)} />
        <div className={css.actions}>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit">
            Set the day
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
