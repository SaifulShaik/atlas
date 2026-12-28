import { AudioLines } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { nextThing, stepNow } from '../../../shared/schedule.ts';
import { sayDay } from '../../../shared/talk/words.ts';
import { clock, DAY_MINUTES, minutesOf } from '../../../shared/times.ts';
import { toDay } from '../../../shared/dates.ts';
import { commandKeys } from '../../app/commands.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { attempt } from '../../store/actions.ts';
import { tickStep, useCalendar } from '../../store/calendar.ts';
import { toggleTalk } from '../../store/ui.ts';
import { A, Button, Check, Kbd } from '../../ui/index.ts';
import css from './home.module.css';

/** What is on now and next. Looks at the clock only when that changes, and never while the page is hidden. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  const world = useCalendar(toDay(now));
  const step = stepNow(world, now);
  const next = nextThing(world, now);
  const ends = Math.min(step?.until ?? DAY_MINUTES, next && toDay(next.at) === toDay(now) ? minutesOf(next.at) : DAY_MINUTES);
  useEffect(() => {
    let timer = 0;
    const plan = (): void => {
      clearTimeout(timer);
      if (document.hidden) return;
      const end = new Date(now);
      end.setHours(0, ends, 0, 500);
      timer = window.setTimeout(() => setNow(new Date()), Math.max(500, end.getTime() - Date.now()));
    };
    const onSight = (): void => {
      if (!document.hidden) setNow(new Date());
      plan();
    };
    plan();
    document.addEventListener('visibilitychange', onSight);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onSight);
    };
  }, [now, ends]);
  return { today: toDay(now), step, next };
}

/** The start of the app for somebody who would rather talk: one way in, and what is on. */
export function Home({ children }: { children?: ReactNode }) {
  const { today, step, next } = useNow();
  return (
    <div className={css.home} data-home>
      {children}
      {(step || next) && (
        <div className={css.now}>
          {step && (
            <label>
              <Check key={step.thing.key} label={step.thing.title} onChange={() => void attempt(() => tickStep(step.thing.step, today))} />
              <span className="truncate">{step.thing.title}</span>
            </label>
          )}
          {next && (
            <p className="truncate">
              Next:{' '}
              <A to={{ view: 'calendar', mode: 'day', at: next.thing.day }}>
                {next.thing.title}
              </A>{' '}
              {next.thing.day === today ? '' : `${sayDay(next.thing.day, today)} `}at {clock(minutesOf(next.at))}
            </p>
          )}
        </div>
      )}
      {!ON_PHONE && (
        <Button variant="primary" size="large" icon={AudioLines} className={css.talk} data-talk onClick={toggleTalk}>
          Talk to Atlas <Kbd keys={commandKeys('talk')!} />
        </Button>
      )}
    </div>
  );
}
