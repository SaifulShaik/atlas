import { AudioLines, CalendarRange, CloudSun, Dumbbell, ListTodo, Newspaper, Repeat, Utensils, Wallet, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { addDays, toDay } from '../../../shared/dates.ts';
import { weekdayOf } from '../../../shared/repeats.ts';
import { stepsOn } from '../../../shared/routines.ts';
import { sky, type Weather } from '../../../shared/outside.ts';
import { sayDay } from '../../../shared/talk/words.ts';
import { whatIsOn, type CalendarWorld, type Thing } from '../../../shared/schedule.ts';
import { arc, eventsLeft, hello, type DayFacts, type Part } from '../../../shared/talk/briefing.ts';
import { clock, readTime } from '../../../shared/times.ts';
import { sumOf } from '../../../shared/meals.ts';
import { FULL_DAYS, WEIGHT } from '../../../shared/training.ts';
import type { Route } from '../../app/router.ts';
import { cx } from '../../lib/cx.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { longDate } from '../../lib/time.ts';
import { plural } from '../../lib/words.ts';
import { attempt } from '../../store/actions.ts';
import { tickStep, useCalendar, usePendingTicks } from '../../store/calendar.ts';
import { useDay } from '../../store/day.ts';
import { lookOutside, useOutside } from '../../store/outside.ts';
import { useLog } from '../../store/life.ts';
import { useTalkState } from '../../store/talk.ts';
import { callTalk, useIsTalking } from '../../store/ui.ts';
import { useVault } from '../../store/vault.ts';
import { A, Button, Check, NoteLink } from '../../ui/index.ts';
import { factsOf } from './facts.ts';
import css from './start.module.css';

/** The time, minute by minute. A hidden page does not look at the clock. */
function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const look = (): void => {
      clearTimeout(timer);
      if (document.hidden) return;
      setNow(new Date());
      timer = window.setTimeout(look, 60_000 - (Date.now() % 60_000) + 50);
    };
    look();
    document.addEventListener('visibilitychange', look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);
  return now;
}

/** The whole day at a glance. While Atlas talks about a part, that part is lit and the others step back. */
export default function Start() {
  const now = useMinute();
  const today = toDay(now);
  const world = useCalendar(today);
  const state = useVault();
  const { weather, news } = useOutside();
  const facts = factsOf(state, now);
  const { city, news: feeds } = state.settings.talk;
  // Looks again with the clock, and asks only when the last answer is old.
  useEffect(() => void lookOutside(), [now, city, feeds]);
  const lit = useDay(({ lines, at, lit }) => (at === null ? lit : (lines[at]?.part ?? null)));
  // The words of a conversation stand at the bottom, so the week makes room for them.
  const isTalking = useIsTalking() && !ON_PHONE;
  const events = eventsLeft(facts);
  const { training, meals, late, due, paying } = facts;
  const steps = facts.things.filter((thing) => thing.kind === 'step');
  const view = useRef<HTMLDivElement>(null);
  // In a small window the part that Atlas talks about may be further down.
  useEffect(() => {
    if (lit) view.current?.querySelector('section[data-is-lit]')?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [lit]);
  const isEmpty = !facts.things.length && !facts.hasPlan && !meals.length && !late.length && !due.length;

  return (
    <div ref={view} className={cx(css.day, isTalking && css.talking)} data-lit={lit ?? undefined}>
      <header className={css.head}>
        <h1>{hello(facts.minutes)}{facts.name && `, ${facts.name}`}</h1>
        <p>{longDate(today)}</p>
        {!ON_PHONE && !isTalking && (
          <Button variant="primary" icon={AudioLines} onClick={() => callTalk('Start my day')}>
            Start my day
          </Button>
        )}
      </header>
      <div className={css.board}>
        <Dial facts={facts} lit={lit} />
        <div className={css.side}>
          {weather && <Sky weather={weather} today={today} lit={lit} />}
          <Card part="events" title="Coming up" icon={CalendarRange} to={{ view: 'calendar', mode: 'day' }} lit={lit}>
            {events.length ? (
              <ul className={css.list}>
                {events.slice(0, 5).map((thing) => (
                  <li key={thing.key}>
                    <span className={css.time}>{thing.start === null ? 'All day' : clock(thing.start)}</span>
                    <NoteLink path={thing.path}>{thing.title}</NoteLink>
                  </li>
                ))}
              </ul>
            ) : (
              <p>Nothing more today.</p>
            )}
            <More count={events.length - 5} />
          </Card>
          <Card part="tasks" title="Tasks" icon={ListTodo} to={{ view: 'today' }} lit={lit} side={late.length > 0 ? `${late.length} late` : undefined}>
            {late.length + due.length ? (
              <ul className={css.list}>
                {[...late.map((text) => ({ text, isLate: true })), ...due.map((text) => ({ text, isLate: false }))].slice(0, 5).map(({ text, isLate }, i) => (
                  <li key={i}>
                    <span className={css.time}>{isLate ? 'Late' : 'Today'}</span>
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p>Nothing is due.</p>
            )}
            <More count={late.length + due.length - 5} />
          </Card>
          {paying.length > 0 && (
            <Card part="money" title="Paid soon" icon={Wallet} to={{ view: 'subscriptions' }} lit={lit}>
              <ul className={css.list}>
                {paying.map(({ title, when }) => (
                  <li key={title}>
                    <span className={css.time}>{when}</span>
                    <span>{title}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <div className={cx(css.side, css.first)}>
          {facts.hasPlan && (
            <Card part="training" title="Training" icon={Dumbbell} to={{ view: 'fitness' }} lit={lit} side={`${facts.trained} of 7 days`}>
              {training?.exercises.length ? (
                <>
                  <p className={css.big}>{training.name}</p>
                  <ul className={css.list}>
                    {training.exercises.slice(0, 6).map(({ name, sets, reps }, i) => (
                      <li key={i}>
                        <span className={css.name}>{name}</span>
                        <span className={css.number}>
                          {sets} × {reps}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <More count={training.exercises.length - 6} />
                </>
              ) : (
                <p className={css.big}>Rest</p>
              )}
            </Card>
          )}
          {meals.length > 0 && (
            <Card part="food" title="Food" icon={Utensils} to={{ view: 'fitness' }} lit={lit} side={`${Math.round(sumOf(meals).protein)} g protein`}>
              <p className={css.big}>{Math.round(sumOf(meals).kcal).toLocaleString('en-GB')} kcal</p>
              <ul className={css.list}>
                {meals.map(({ name, time, foods }, i) => (
                  <li key={i}>
                    <span className={css.time}>{time ?? ''}</span>
                    <span className={css.name}>{name}</span>
                    <span className={css.number}>{Math.round(foods.reduce((sum, { kcal }) => sum + kcal, 0))}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {steps.length > 0 && <Routine steps={steps} today={today} lit={lit} world={world} />}
          {news.length > 0 && (
            <Card part="news" title="News" icon={Newspaper} lit={lit}>
              <ul className={css.news}>
                {news.slice(0, 4).map(({ title, link, from }) => (
                  <li key={link}>
                    <a href={link} target="_blank" rel="noreferrer noopener">
                      {title}
                    </a>
                    <small>{from}</small>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
      {isTalking ? null : isEmpty ? (
        <p className={css.empty}>Your day is empty. Tell Atlas what is on, such as “Lunch with Ana at 1” or “Plan my workouts for four days a week”, and it shows up here.</p>
      ) : (
        <Week world={world} today={today} />
      )}
    </div>
  );
}

const More = ({ count }: { count: number }) => (count > 0 ? <p className={css.more}>and {count} more</p> : null);

function Card({ part, title, icon: Icon, to, lit, side, children }: { part: Part; title: string; icon: LucideIcon; to?: Route; lit: Part | null; side?: string; children: ReactNode }) {
  return (
    <section className={css.card} data-part={part} data-is-lit={lit === part || undefined} aria-label={title}>
      <h2>
        <Icon size={15} strokeWidth={1.75} aria-hidden />
        {to ? <A to={to}>{title}</A> : title}
        {side && <span>{side}</span>}
      </h2>
      {children}
    </section>
  );
}

function Sky({ weather: { city, now, days }, today, lit }: { weather: Weather; today: string; lit: Part | null }) {
  const at = days.findIndex(({ day }) => day === today);
  if (at < 0) return null;
  const { code, high, low, wet } = days[at]!;
  return (
    <Card part="weather" title="Weather" icon={CloudSun} lit={lit} side={city}>
      <p className={css.big}>
        {now ? `${Math.round(now.degrees)}°, ` : ''}
        {sky(now?.code ?? code)}
      </p>
      <ul className={css.list}>
        {[{ name: 'Today', code, high, low, wet }, ...days.slice(at + 1, at + 3).map((one) => ({ name: sayDay(one.day, today), ...one }))].map((one) => (
          <li key={one.name}>
            <span className={css.time}>{one.name.charAt(0).toUpperCase() + one.name.slice(1)}</span>
            <span className={css.name}>{one.wet >= 25 ? `${sky(one.code)}, ${one.wet} %` : sky(one.code)}</span>
            <span className={css.number}>
              {Math.round(one.low)}° to {Math.round(one.high)}°
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const WEEKS = 12;

/** The steps of today to tick, and how much of the routine was done on each day of the last weeks. */
function Routine({ steps, today, lit, world }: { steps: Extract<Thing, { kind: 'step' }>[]; today: string; lit: Part | null; world: CalendarWorld }) {
  const pendingOf = usePendingTicks();
  const isDone = (thing: Extract<Thing, { kind: 'step' }>): boolean => pendingOf(thing.step, today) ?? thing.done;
  const done = steps.filter(isDone).length;
  const first = addDays(today, -((weekdayOf(today) + 6) % 7) - (WEEKS - 1) * 7);
  const days = Array.from({ length: WEEKS * 7 }, (_, i) => addDays(first, i));
  const share = (day: string): number => {
    const planned = stepsOn(world.routines, day).length;
    return planned ? Math.min(1, (world.ticks.get(day)?.size ?? 0) / planned) : 0;
  };
  return (
    <Card part="routine" title="Routine" icon={Repeat} to={{ view: 'calendar', mode: 'routine' }} lit={lit} side={`${done} of ${steps.length}`}>
      <ul className={css.list}>
        {steps
          .toSorted((a, b) => Number(isDone(a)) - Number(isDone(b)))
          .slice(0, 5)
          .map((thing) => (
            <li key={thing.key} className={cx(isDone(thing) && css.done)}>
              <label>
                <Check label={thing.title} checked={isDone(thing)} onChange={(event) => void attempt(() => tickStep(thing.step, today, event.target.checked))} />
                <span className={css.name}>{thing.title}</span>
              </label>
              <span className={css.number}>{thing.start === null ? '' : clock(thing.start)}</span>
            </li>
          ))}
      </ul>
      <More count={steps.length - 5} />
      <div className={css.weeks} role="img" aria-label={`Your routine in the last ${WEEKS} weeks: something was done on ${plural(days.filter((day) => share(day) > 0).length, 'day')}.`}>
        {days.map((day) => (
          <i key={day} data-is-later={day > today || undefined} style={{ '--share': share(day) } as CSSProperties} />
        ))}
      </div>
    </Card>
  );
}

/** Without an end, an event is drawn as an hour and a step of the routine as a moment. */
const UNTIMED = { event: 60, step: 20 };

const kindOf = (thing: Thing): Part => (thing.kind === 'step' ? 'routine' : thing.kind === 'event' ? 'events' : thing.kind === 'task' ? 'tasks' : 'money');

/** All 24 hours in one ring: events outside, the routine inside, meals as dots, and a hand for now. */
function Dial({ facts, lit }: { facts: DayFacts; lit: Part | null }) {
  const { minutes, things, meals } = facts;
  const ring = useRef<SVGCircleElement>(null);
  // The voice moves one circle, ten times a second and only while somebody talks.
  useEffect(
    () =>
      useTalkState.subscribe(({ level, state }) => {
        ring.current?.style.setProperty('--level', String(state === 'speaking' || state === 'listening' ? level : 0));
      }),
    [],
  );
  const timed = things.flatMap((thing) => (thing.start === null || (thing.kind !== 'event' && thing.kind !== 'step') ? [] : { thing, start: thing.start, end: thing.end ?? thing.start + UNTIMED[thing.kind] }));
  const next = timed.find(({ start, thing }) => start > minutes && !(thing.kind === 'step' && thing.done));
  const angle = (minutes / 1440) * 360;
  const events = eventsLeft(facts).length;
  return (
    <figure className={css.dial}>
      <svg viewBox="0 0 200 200" role="img" aria-label={`It is ${clock(minutes)}. ${timed.length ? `${plural(timed.length, 'thing')} with a time today.` : 'Nothing has a time today.'}`}>
        <circle ref={ring} className={css.voice} cx="100" cy="100" r="58" />
        {Array.from({ length: 96 }, (_, i) => (
          <line key={i} className={css.tick} data-is-hour={i % 4 === 0 || undefined} x1="100" x2="100" y1={i % 4 === 0 ? 5 : 6.5} y2="9" transform={`rotate(${i * 3.75} 100 100)`} />
        ))}
        {[0, 6, 12, 18].map((hour) => (
          <text key={hour} className={css.hour} x={100 + 73 * Math.sin((hour / 12) * Math.PI)} y={100 - 73 * Math.cos((hour / 12) * Math.PI)} dy="0.35em">
            {hour}
          </text>
        ))}
        <path className={css.past} d={arc(0, Math.max(minutes, 13), 84)} />
        {timed.map(({ thing, start, end }) => (
          <path key={thing.key} className={css.block} data-part={kindOf(thing)} data-is-lit={lit === kindOf(thing) || undefined} data-is-over={end < minutes || (thing.kind === 'step' && thing.done) || undefined} d={arc(start, end, thing.kind === 'event' ? 88 : 81)}>
            <title>{`${clock(start)} ${thing.title}`}</title>
          </path>
        ))}
        {meals.flatMap(({ name, time }) => {
          const at = readTime(time ?? '');
          if (at === null) return [];
          const turn = (at / 1440) * 2 * Math.PI;
          return (
            <circle key={name} className={css.meal} data-part="food" data-is-lit={lit === 'food' || undefined} data-is-over={at < minutes || undefined} cx={100 + 94.5 * Math.sin(turn)} cy={100 - 94.5 * Math.cos(turn)} r="2.2">
              <title>{`${clock(at)} ${name}`}</title>
            </circle>
          );
        })}
        <g className={css.hand} transform={`rotate(${angle} 100 100)`}>
          <line x1="100" x2="100" y1="40" y2="10" />
          <circle cx="100" cy="10" r="2.4" />
        </g>
      </svg>
      <figcaption>
        <strong>{clock(minutes)}</strong>
        <span>{events ? `${plural(events, 'event')} to go` : 'No more events'}</span>
        {next && (
          <span className={css.next}>
            Next {next.thing.title}, {clock(next.start)}
          </span>
        )}
      </figcaption>
    </figure>
  );
}

/** The next seven days as columns, and how the weight went when it was written down. */
function Week({ world, today }: { world: CalendarWorld; today: string }) {
  const weights = useLog()
    .filter(({ name }) => name === WEIGHT)
    .slice(0, 30)
    .toReversed();
  const values = weights.map(({ sets }) => sets[0]?.weight ?? 0);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  return (
    <div className={css.below}>
      <section className={css.week} aria-label="The next seven days">
        {days.map((day) => {
          const timed = whatIsOn(world, day).filter((thing) => thing.day === day && thing.start !== null && (thing.kind === 'event' || thing.kind === 'step'));
          const events = timed.filter(({ kind }) => kind === 'event').length;
          return (
            <A key={day} to={{ view: 'calendar', mode: 'day', at: day }} aria-label={`${FULL_DAYS[weekdayOf(day)]}, ${events ? plural(events, 'event') : 'no events'}`} aria-current={day === today ? 'date' : undefined}>
              <span>{FULL_DAYS[weekdayOf(day)]!.slice(0, 3)}</span>
              <span className={css.column} aria-hidden>
                {timed.map((thing) => (
                  <i key={thing.key} data-part={kindOf(thing)} style={{ top: `${(thing.start! / 1440) * 100}%`, height: `${Math.max(3, (((thing.end ?? thing.start! + UNTIMED[thing.kind === 'event' ? 'event' : 'step']) - thing.start!) / 1440) * 100)}%` }} />
                ))}
              </span>
            </A>
          );
        })}
      </section>
      {values.length > 2 && (
        <section className={css.weight} aria-label="Weight">
          <h2>
            Weight{' '}
            <span>
              {values.at(-1)} {weights.at(-1)!.unit}
            </span>
          </h2>
          <svg viewBox="0 0 200 60" preserveAspectRatio="none" role="img" aria-label={`From ${values[0]} to ${values.at(-1)} ${weights.at(-1)!.unit}`}>
            <polyline points={values.map((value, i) => `${(i / (values.length - 1)) * 200},${high === low ? 30 : 56 - ((value - low) / (high - low)) * 52}`).join(' ')} />
          </svg>
        </section>
      )}
    </div>
  );
}

