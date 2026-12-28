import { useState } from 'react';
import { EVERY_DAY, inWeekOrder, type Weekday } from '../../../shared/repeats.ts';
import { PARTS, stepProblem, type Step, type StepKind, type StepText } from '../../../shared/routines.ts';
import { clock, lengthTo, readTime } from '../../../shared/times.ts';
import { messageOf } from '../../lib/api.ts';
import { addRoutineStep, dropStep, editStep } from '../../store/calendar.ts';
import { tell, type Done } from '../../store/tidy.ts';
import { A, Button, Dialog, Problem, Segments, TextField } from '../../ui/index.ts';
import { DaysField } from './DaysField.tsx';
import css from './forms.module.css';

const KINDS: { value: StepKind; label: string }[] = [
  { value: 'step', label: 'Step' },
  { value: 'rule', label: 'Rule' },
  { value: 'take', label: PARTS.take },
];

interface StepFormProps {
  step?: Step;
  /** The routine it goes into. */
  path: string;
  kind?: StepKind;
  /** From the calendar there is a way to the whole routine. */
  linked?: boolean;
  onClose: () => void;
}

/** Adds a step to a routine, or changes one on all its days. */
export function StepForm({ step, path, kind: given = 'step', linked, onClose }: StepFormProps) {
  const [kind, setKind] = useState(step?.kind ?? given);
  const [name, setName] = useState(step?.name ?? '');
  const [amount, setAmount] = useState(step?.amount ?? '');
  const [from, setFrom] = useState(step && step.start !== null ? clock(step.start) : '');
  const [to, setTo] = useState(step && step.start !== null && step.length !== null ? clock(step.start + step.length) : '');
  const [days, setDays] = useState<Weekday[]>(step?.days ?? EVERY_DAY);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const heading = step ? 'Change the step' : 'Add to the routine';

  const run = async (work: () => Promise<Done>): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const done = await work();
      onClose();
      void tell(Promise.resolve(done));
    } catch (error) {
      setProblem(messageOf(error));
      setBusy(false);
    }
  };
  const save = (): void => {
    const start = readTime(from);
    const end = readTime(to);
    const next: StepText = { start, length: start === null || end === null ? null : lengthTo(start, end) || null, name: name.trim(), amount: amount.trim() || null, days: inWeekOrder(days) };
    const wrong = to && !from ? 'Say when it starts as well.' : stepProblem(next);
    setProblem(wrong);
    if (!wrong) void run(() => (step ? editStep(step, next) : addRoutineStep(next, kind, path)));
  };

  return (
    <Dialog label={heading} onClose={onClose}>
      <form
        className={css.form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <h2>{heading}</h2>
        {!step && <Segments label="What it is" value={kind} options={KINDS} onChange={setKind} />}
        <TextField label="Name" autoFocus autoComplete="off" placeholder={kind === 'rule' ? 'No phone for the first hour' : undefined} value={name} onChange={(event) => setName(event.target.value)} />
        <TextField label="How much" hint="Such as 15 min or 50 pages. It can stay empty." autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} />
        <div className={css.fields}>
          <TextField type="time" label="Starts" hint="Empty means any time" value={from} onChange={(event) => setFrom(event.target.value)} />
          <TextField type="time" label="Ends" hint={from && to && to < from ? 'The next day' : undefined} value={to} onChange={(event) => setTo(event.target.value)} />
        </div>
        <DaysField label="Days" days={days} onChange={setDays} />
        {problem && <Problem>{problem}</Problem>}
        <div className={css.end}>
          {linked && (
            <p>
              <A to={{ view: 'calendar', mode: 'routine', at: path }}>Open the routine</A>
            </p>
          )}
          {step && (
            <Button variant="danger" onClick={() => void run(() => dropStep(step))}>
              Take out
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" busy={busy}>
            {step ? 'Save' : 'Add'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
