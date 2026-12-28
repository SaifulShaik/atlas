import { DAY_NAMES, daysText, EVERY_DAY, WEEK, WEEKEND, WORKDAYS, type Weekday } from '../../../shared/repeats.ts';
import { cx } from '../../lib/cx.ts';
import { Button } from '../../ui/index.ts';
import css from './forms.module.css';

export const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Days of the week to tick, with short cuts for the usual ones. */
export function DaysField({ label, days, onChange, quick = true, error }: { label: string; days: Weekday[]; onChange: (days: Weekday[]) => void; quick?: boolean; error?: string }) {
  return (
    <fieldset className={css.days}>
      <legend>{label}</legend>
      <div>
        {WEEK.map((day) => (
          <label key={day} className={cx(days.includes(day) && css.chosen)}>
            <input type="checkbox" aria-label={LONG[day]} checked={days.includes(day)} onChange={() => onChange(days.includes(day) ? days.filter((one) => one !== day) : [...days, day])} />
            {DAY_NAMES[day]}
          </label>
        ))}
      </div>
      {quick && (
        <div>
          {[EVERY_DAY, WORKDAYS, WEEKEND].map((some) => (
            <Button key={some.length} variant="quiet" size="small" onClick={() => onChange(some)}>
              {daysText(some)[0]!.toUpperCase() + daysText(some).slice(1)}
            </Button>
          ))}
        </div>
      )}
      {error && (
        <p className={css.error} role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
