import { shortDay } from '../../lib/time.ts';
import type { Scope } from '../../store/calendar.ts';
import { Button, Dialog } from '../../ui/index.ts';
import css from './forms.module.css';

export interface ScopeRequest {
  /** What is about to happen: "Move", "Change" or "Delete". */
  verb: string;
  title: string;
  day: string;
  answer: (scope: Scope | null) => void;
}

/** An event that comes again: is only this day meant, or every time? */
export function ScopeDialog({ verb, title, day, answer }: ScopeRequest) {
  const heading = `${verb} "${title}"`;
  return (
    <Dialog label={heading} onClose={() => answer(null)}>
      <div className={css.form}>
        <h2>{heading}</h2>
        <p>It comes again and again. Which ones do you mean?</p>
        <div className={css.end}>
          <Button onClick={() => answer(null)}>Cancel</Button>
          <Button onClick={() => answer('all')}>Every time</Button>
          <Button variant="primary" autoFocus onClick={() => answer('day')}>
            Only {shortDay(day)}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
