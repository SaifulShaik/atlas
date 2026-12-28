import { useState, type ChangeEvent } from 'react';
import { isDay } from '../../../shared/dates.ts';
import type { CalendarEvent, EventPlan } from '../../../shared/events.ts';
import { titleProblem } from '../../../shared/paths.ts';
import { EVERY_DAY, inWeekOrder, repeatText, weekdayOf, WORKDAYS, type Repeat, type Weekday } from '../../../shared/repeats.ts';
import { clock, lengthTo, readTime } from '../../../shared/times.ts';
import { messageOf } from '../../lib/api.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import type { Scope } from '../../store/calendar.ts';
import { addEvent, editEvent, removeEvent } from '../../store/calendar.ts';
import { tell, type Done } from '../../store/tidy.ts';
import { Button, Dialog, NoteLink, Problem, Select, Switch, TextField } from '../../ui/index.ts';
import { DaysField } from './DaysField.tsx';
import css from './forms.module.css';

type Often = 'never' | 'daily' | 'weekdays' | 'days' | 'week' | 'month';

function oftenOf(repeat: Repeat | null): Often {
  if (repeat === null) return 'never';
  if (!Array.isArray(repeat)) return repeat;
  return repeatText(repeat) === 'daily' ? 'daily' : repeatText(repeat) === 'weekdays' ? 'weekdays' : 'days';
}

interface EventFormProps {
  /** The event to change, and the day it was seen on. */
  event?: CalendarEvent;
  day: string;
  /** Where somebody clicked. Null is the whole day. */
  start?: number | null;
  /** Asks which ones are meant, for one that comes again. */
  askScope: (verb: string, event: CalendarEvent, day: string) => Promise<Scope | null>;
  onClose: () => void;
}

/** Adds an event, or changes one. */
export function EventForm({ event, day, start = null, askScope, onClose }: EventFormProps) {
  const [title, setTitle] = useState(event?.title ?? '');
  const [date, setDate] = useState(day);
  const first = event ? event.start : start;
  const length = event ? event.length : start === null ? null : 60;
  const [from, setFrom] = useState(first === null ? '' : clock(first));
  const [to, setTo] = useState(first === null || length === null ? '' : clock(first + length));
  const [place, setPlace] = useState(event?.place ?? '');
  const [people, setPeople] = useState(event?.people.join(', ') ?? '');
  const [meeting, setMeeting] = useState(event?.meeting ?? false);
  const [often, setOften] = useState<Often>(oftenOf(event?.repeat ?? null));
  const [days, setDays] = useState<Weekday[]>(Array.isArray(event?.repeat) ? event.repeat : [weekdayOf(day)]);
  const [until, setUntil] = useState(event?.until ?? '');
  const [tried, setTried] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const heading = event ? 'Change the event' : 'Add an event';

  const wrong = {
    title: titleProblem(title),
    date: isDay(date) ? null : 'Choose a full date.',
    to: to && !from ? 'Say when it starts as well.' : null,
    days: often === 'days' && !days.length ? 'Choose at least one day.' : null,
    until: often !== 'never' && until && (!isDay(until) || until < date) ? 'Choose a day after the first one.' : null,
  };
  const shown = tried ? wrong : { title: null, date: null, to: null, days: null, until: null };
  const type = (set: (value: string) => void) => (change: ChangeEvent<HTMLInputElement>) => set(change.target.value);

  const planOf = (): EventPlan => {
    const begins = readTime(from);
    const ends = readTime(to);
    const repeat: Repeat | null = { never: null, daily: EVERY_DAY, weekdays: WORKDAYS, days: inWeekOrder(days), week: 'week' as const, month: 'month' as const }[often];
    return { title: title.trim(), date, start: begins, length: begins === null || ends === null ? null : lengthTo(begins, ends) || null, place: place.trim() || null, people: people.split(',').map((name) => name.trim()).filter(Boolean), meeting, repeat, until: until || null };
  };

  const run = async (verb: string, work: (scope: Scope) => Promise<Done>, ask = true): Promise<void> => {
    if (busy) return;
    const scope = event?.repeat && ask ? await askScope(verb, event, day) : 'all';
    if (!scope) return;
    setBusy(true);
    setFailed(null);
    try {
      const done = await work(scope);
      onClose();
      void tell(Promise.resolve(done));
    } catch (error) {
      setFailed(messageOf(error));
      setBusy(false);
    }
  };

  const save = (): void => {
    setTried(true);
    if (Object.values(wrong).some(Boolean)) return;
    const plan = planOf();
    // How often it comes is about all of them, so there is nothing to ask.
    const oftenChanged = !!event?.repeat && ((plan.repeat && repeatText(plan.repeat)) !== repeatText(event.repeat) || plan.until !== event.until);
    void run('Change', (scope) => (event ? editEvent(event, day, plan, scope) : addEvent(plan)), !oftenChanged);
  };

  return (
    <Dialog label={heading} onClose={onClose} wide>
      <form
        className={css.form}
        noValidate
        onSubmit={(submit) => {
          submit.preventDefault();
          save();
        }}
      >
        <h2>{heading}</h2>
        {/* A new name moves the file, which a phone may not do. */}
        <TextField label="Name" autoFocus={!(event && ON_PHONE)} readOnly={!!event && ON_PHONE} hint={event && ON_PHONE ? 'You can change the name on your computer.' : undefined} autoComplete="off" value={title} error={shown.title} onChange={type(setTitle)} />
        <div className={css.fields}>
          <TextField type="date" label="Day" value={date} error={shown.date} onChange={type(setDate)} />
          <TextField type="time" label="Starts" hint="Empty means all day" value={from} onChange={type(setFrom)} />
          <TextField type="time" label="Ends" hint={from && to && to < from ? 'The next day' : undefined} value={to} error={shown.to} onChange={type(setTo)} />
        </div>
        <div className={css.fields}>
          <TextField label="Place" autoComplete="off" value={place} onChange={type(setPlace)} />
          <TextField label="People" hint="With commas between them" autoComplete="off" value={people} onChange={type(setPeople)} />
        </div>
        <div className={css.fields}>
          <Select label="Comes again" value={often} onChange={(change) => setOften(change.target.value as Often)}>
            <option value="never">No</option>
            <option value="daily">Every day</option>
            <option value="weekdays">Monday to Friday</option>
            <option value="days">On chosen days</option>
            <option value="week">Every week</option>
            <option value="month">Every month</option>
          </Select>
          {often !== 'never' && <TextField type="date" label="Until" hint="Empty means no end" value={until} error={shown.until} onChange={type(setUntil)} />}
        </div>
        {often === 'days' && <DaysField label="Days" days={days} onChange={setDays} quick={false} error={shown.days ?? undefined} />}
        {!event?.notes && <Switch label="This is a meeting" hint="Its note is the place to write down what was said." checked={meeting} onChange={setMeeting} />}
        {failed && <Problem>{failed}</Problem>}
        <div className={css.end}>
          {event && (
            <p>
              <NoteLink path={event.path}>{event.meeting && !event.notes ? 'Open the meeting notes' : 'Open its note'}</NoteLink>
            </p>
          )}
          {/* Every time means the whole note, and a phone may not throw one away. */}
          {event && !ON_PHONE && (
            <Button variant="danger" onClick={() => void run('Delete', (scope) => removeEvent(event, day, scope))}>
              Delete
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" busy={busy}>
            {event ? 'Save' : 'Add'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
