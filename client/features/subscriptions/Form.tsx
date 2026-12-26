import { useState, type ChangeEvent } from 'react';
import { EVERY } from '../../../shared/cycles.ts';
import type { Subscription } from '../../../shared/subscriptions.ts';
import { messageOf } from '../../lib/api.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { addSubscription, editSubscription } from '../../store/subscriptions.ts';
import { tell } from '../../store/tidy.ts';
import { useKind } from '../../store/workspaces.ts';
import { useSettings } from '../../store/vault.ts';
import { Button, Dialog, Problem, Select, Switch, TextField } from '../../ui/index.ts';
import { changeOf, checkForm, emptyForm, formOf, type FormProblems, type FormValues } from './form.ts';
import css from './subscriptions.module.css';

/** Adds a subscription, or changes the one that is given. */
export function SubscriptionForm({ sub, currency, onClose }: { sub?: Subscription; currency: string | null; onClose: () => void }) {
  const [before] = useState(() => (sub ? formOf(sub) : null));
  const [values, setValues] = useState<FormValues>(() => before ?? emptyForm(currency));
  const [problems, setProblems] = useState<FormProblems>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lead = useSettings().reminders.days;
  const personal = useKind() === 'personal';
  const title = sub ? `Change "${sub.title}"` : 'Add a subscription';

  const field = (name: Exclude<keyof FormValues, 'trial'>) => ({
    value: values[name],
    error: problems[name],
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      setValues({ ...values, [name]: event.target.value });
      setProblems({ ...problems, [name]: undefined });
    },
  });

  const save = async (): Promise<void> => {
    const found = checkForm(values);
    setProblems(found);
    if (Object.keys(found).length || busy) return;
    setBusy(true);
    setFailed(null);
    try {
      const change = changeOf(values, before);
      const done = await (sub ? editSubscription(sub, values.name, change) : addSubscription(values.name, change));
      onClose();
      void tell(Promise.resolve(done));
    } catch (error) {
      setFailed(messageOf(error));
      setBusy(false);
    }
  };

  return (
    <Dialog label={title} onClose={onClose} wide>
      <form
        className={css.form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <h2>{title}</h2>
        {/* A new name moves the file. */}
        <TextField label="Name" autoFocus={!(sub && ON_PHONE)} readOnly={!!sub && ON_PHONE} hint={sub && ON_PHONE ? 'You can change the name on your computer.' : undefined} autoComplete="off" {...field('name')} />
        <div className={css.fields}>
          <TextField label="Price" inputMode="decimal" autoComplete="off" {...field('price')} />
          <TextField label="Currency" autoComplete="off" placeholder="EUR" {...field('currency')} />
          <Select label="Paid every" {...field('every')}>
            <option value="">Not known</option>
            {EVERY.map((every) => (
              <option key={every} value={every}>
                {every[0]!.toUpperCase() + every.slice(1)}
              </option>
            ))}
          </Select>
          <TextField type="date" label={values.trial ? 'The trial ends' : 'Next payment'} {...field('next')} />
        </div>
        <Switch label="Still a free trial" checked={values.trial} onChange={(trial) => setValues({ ...values, trial })} />
        <div className={css.fields}>
          {!personal && <TextField label="Owner" hint="Who decides to keep it" autoComplete="off" {...field('owner')} />}
          <TextField label="Category" hint="Such as tools or insurance" autoComplete="off" {...field('category')} />
          <TextField label="Notice" hint="Days before, to cancel" inputMode="numeric" autoComplete="off" {...field('noticeDays')} />
          <TextField label="Remind me" hint={`Days before. Empty means ${lead}`} inputMode="numeric" autoComplete="off" {...field('remindDays')} />
        </div>
        <TextField label="Link" hint="The page where you can change or cancel it" type="url" autoComplete="off" {...field('link')} />
        {failed && <Problem>{failed}</Problem>}
        <div className={css.end}>
          <p>Never write down card numbers or passwords. These notes are plain files.</p>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" busy={busy}>
            {sub ? 'Save' : 'Add'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
