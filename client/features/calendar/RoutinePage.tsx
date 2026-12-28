import { ArrowDown, ArrowUp, Copy, Pencil, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { isDay } from '../../../shared/dates.ts';
import { EVERY_DAY } from '../../../shared/repeats.ts';
import { PARTS, startsIn, writeStep, type Routine, type Step, type StepKind } from '../../../shared/routines.ts';
import { allSteps, clashesOf, type CalendarWorld } from '../../../shared/schedule.ts';
import { recordOf } from '../../../shared/ticks.ts';
import { clock, readTime } from '../../../shared/times.ts';
import { go } from '../../app/router.ts';
import { useNextFocus } from '../../lib/useNextFocus.ts';
import { longDate, shortDay } from '../../lib/time.ts';
import { plural } from '../../lib/words.ts';
import { addRoutine, currentRoutine, editStep, setRoutineDays, shiftStep } from '../../store/calendar.ts';
import { tell } from '../../store/tidy.ts';
import { askText } from '../../store/ui.ts';
import { titleProblem } from '../../../shared/paths.ts';
import { A, Button, Empty, IconButton, NoteLink, Page, Problem, Section, Select, TextField } from '../../ui/index.ts';
import { CopyDay } from './CopyDay.tsx';
import css from './routine.module.css';
import { StepForm } from './StepForm.tsx';
import { recordText, stepDetail } from './words.ts';

const KINDS: StepKind[] = ['step', 'rule', 'take'];

/** A short day to change into one's own. */
const EXAMPLE = [
  { start: 390, length: null, name: 'Get up', amount: null, days: EVERY_DAY },
  { start: 420, length: 30, name: 'Breakfast at the table', amount: null, days: EVERY_DAY },
  { start: 1260, length: 20, name: 'Write down the day', amount: '3 lines', days: EVERY_DAY },
];

async function start(example: boolean): Promise<void> {
  const name = example ? 'My day' : await askText({ title: 'Start a routine', label: 'Name', value: 'My day', confirm: 'Start', check: titleProblem });
  if (!name) return;
  const done = await tell(addRoutine(name, example ? { steps: EXAMPLE } : {}));
  if (done?.path) go({ view: 'calendar', mode: 'routine', at: done.path });
}

/** The routine that is built here, step by step. The note behind it holds the same lines. */
export function RoutinePage({ world, at }: { world: CalendarWorld; at?: string }) {
  const { routines } = world;
  const routine = routines.find(({ path }) => path === at) ?? currentRoutine() ?? routines[0];
  if (!routine) {
    return (
      <Page title="Your routine" intro={<Back />}>
        <Empty
          title="No routine yet"
          actions={
            <div className={css.buttons}>
              <Button onClick={() => void start(true)}>Start with an example</Button>
              <Button variant="primary" icon={Plus} onClick={() => void start(false)}>
                Start a routine
              </Button>
            </div>
          }
        >
          A routine is a list of what you do on which days, and when. It shows up in Today and in the calendar, and you tick it there.
        </Empty>
      </Page>
    );
  }
  return <Editor key={routine.path} {...{ world, routine }} />;
}

const Back = () => <A to={{ view: 'calendar' }}>Back to the calendar</A>;

function Editor({ world, routine }: { world: CalendarWorld; routine: Routine }) {
  const { routines, events, today, ticks } = world;
  const [open, setOpen] = useState<{ kind: 'step'; step?: Step; of?: StepKind } | { kind: 'copy' } | null>(null);
  const keepFocus = useNextFocus('[data-step]', 'button');
  const clashes = useMemo(() => clashesOf(routine, events, today), [routine, events, today]);
  const steps = allSteps(world);
  const close = (): void => setOpen(null);
  return (
    <Page
      title={routine.title}
      intro={
        <>
          {whenText(routine, today)} <Back />
        </>
      }
      actions={
        <>
          {routines.length > 1 && (
            <Select label="Routine" hideLabel value={routine.path} onChange={(event) => go({ view: 'calendar', mode: 'routine', at: event.target.value })}>
              {routines.map(({ path, title }) => (
                <option key={path} value={path}>
                  {title}
                </option>
              ))}
            </Select>
          )}
          <Button icon={Copy} onClick={() => setOpen({ kind: 'copy' })} disabled={!routine.steps.length}>
            Copy a day
          </Button>
          <Button variant="primary" icon={Plus} onClick={() => setOpen({ kind: 'step' })}>
            Add a step
          </Button>
        </>
      }
    >
      <div className={css.when} data-saves>
        <DateField label="First day" value={routine.starts} onSave={(starts) => void tell(setRoutineDays(routine, { starts }))} />
        <DateField label="Last day" hint="Empty means no end" value={routine.ends} onSave={(ends) => void tell(setRoutineDays(routine, { ends }))} />
        <NoteLink path={routine.path}>Open as a note</NoteLink>
      </div>
      {clashes.map(({ step, event, days }) => (
        <Problem key={`${step.line} ${event.path}`} action={<A to={{ view: 'calendar', mode: 'day', at: days[0] }}>Show the day</A>}>
          "{step.name}" at {clock(step.start!)} clashes with "{event.title}" on {shortDay(days[0]!)}
          {days.length > 1 && ` and ${plural(days.length - 1, 'more day')}`}.
        </Problem>
      ))}
      <div {...keepFocus} data-saves>
        {KINDS.map((kind) => {
          const own = routine.steps.filter((step) => step.kind === kind);
          return (
            <Section
              key={kind}
              title={PARTS[kind]}
              count={own.length || undefined}
              action={
                <Button variant="quiet" size="small" icon={Plus} aria-label={`Add to ${PARTS[kind]}`} onClick={() => setOpen({ kind: 'step', of: kind })}>
                  Add
                </Button>
              }
            >
              {own.length ? (
                <ol className={css.steps}>
                  {own.map((step, i) => (
                    <StepRow key={`${step.line} ${step.raw}`} step={step} record={recordText(recordOf(step, routine, steps, ticks, today))} first={i === 0} last={i === own.length - 1} onEdit={() => setOpen({ kind: 'step', step })} />
                  ))}
                </ol>
              ) : (
                <p className={css.none}>{{ step: 'What you do, and when.', rule: 'What holds without a time, such as no phone for the first hour.', take: 'What you do not want to forget to take.' }[kind]}</p>
              )}
            </Section>
          );
        })}
      </div>
      {open?.kind === 'step' && <StepForm path={routine.path} step={open.step} kind={open.of} onClose={close} />}
      {open?.kind === 'copy' && <CopyDay routine={routine} onClose={close} />}
    </Page>
  );
}

function whenText(routine: Routine, today: string): string {
  const ahead = startsIn(routine, today);
  if (ahead !== null) return `Starts ${ahead === 1 ? 'tomorrow' : `in ${ahead} days`}, on ${longDate(routine.starts!)}.`;
  if (routine.ends !== null && routine.ends < today) return `It ended on ${longDate(routine.ends)}.`;
  return routine.starts ? `It counts since ${longDate(routine.starts)}.` : 'It counts every day.';
}

/** Saves when the field is left, so that a date can be typed in peace. */
function DateField({ label, hint, value, onSave }: { label: string; hint?: string; value: string | null; onSave: (day: string | null) => void }) {
  const [text, setText] = useState<string | null>(null);
  const save = (): void => {
    if (text !== null && text !== (value ?? '') && (text === '' || isDay(text))) onSave(text || null);
    setText(null);
  };
  return <TextField type="date" label={label} hint={hint} value={text ?? value ?? ''} onChange={(event) => setText(event.target.value)} onBlur={save} onKeyDown={(event) => event.key === 'Enter' && save()} />;
}

function StepRow({ step, record, first, last, onEdit }: { step: Step; record: string; first: boolean; last: boolean; onEdit: () => void }) {
  const [time, setTime] = useState<string | null>(null);
  const shown = step.start === null ? '' : clock(step.start);
  const save = (): void => {
    const start = time === null ? null : readTime(time);
    if (time !== null && time !== shown) void tell(editStep(step, { ...step, start, length: start === null ? null : step.length }));
    setTime(null);
  };
  return (
    <li data-step={step.line}>
      {step.kind !== 'rule' && <TextField type="time" label={`Time of ${step.name}`} hideLabel value={time ?? shown} onChange={(event) => setTime(event.target.value)} onBlur={save} onKeyDown={(event) => event.key === 'Enter' && save()} />}
      <div className={css.words} title={writeStep(step)}>
        <strong>{step.name}</strong>
        {step.length !== null && <span>until {clock(step.start! + step.length)}</span>}
        <span>{stepDetail(step)}</span>
        <small>{record}</small>
      </div>
      <div className={css.tools}>
        <IconButton label={`Move ${step.name} up`} icon={ArrowUp} size="small" disabled={first} onClick={() => void tell(shiftStep(step, -1))} />
        <IconButton label={`Move ${step.name} down`} icon={ArrowDown} size="small" disabled={last} onClick={() => void tell(shiftStep(step, 1))} />
        <IconButton label={`Change ${step.name}`} icon={Pencil} size="small" onClick={onEdit} />
      </div>
    </li>
  );
}
