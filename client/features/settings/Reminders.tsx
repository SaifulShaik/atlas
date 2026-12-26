import { useSettings } from '../../store/vault.ts';
import { save } from './save.ts';
import { SavedField } from './SavedField.tsx';
import css from './settings.module.css';

const MOST = 90;

export function ReminderSettings() {
  const { days } = useSettings().reminders;
  return (
    <div className={css.item}>
      <h3>Subscriptions</h3>
      <SavedField
        label="Days before a payment"
        hint="From this day on a payment, the end of a trial or a last day to cancel shows up in Today. A subscription can have its own number."
        value={String(days)}
        maxLength={2}
        check={(text) => (/^\d+$/.test(text) && Number(text) <= MOST ? null : `Write a number from 0 to ${MOST}.`)}
        save={(text) => save({ reminders: { days: Number(text) } })}
      />
    </div>
  );
}
