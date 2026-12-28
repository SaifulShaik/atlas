import { useEffect, useState } from 'react';
import { DAY_MINUTES, clock, minutesOf } from '../../../shared/times.ts';
import css from './calendar.module.css';

const MINUTE = 60_000;

/** Minutes since midnight. Looks at the clock once a minute, and not at all while the page is hidden. */
function useMinute(): number {
  const [minute, setMinute] = useState(() => minutesOf(new Date()));
  useEffect(() => {
    let timer = 0;
    const look = (): void => {
      clearTimeout(timer);
      setMinute(minutesOf(new Date()));
      if (!document.hidden) timer = window.setTimeout(look, MINUTE - (Date.now() % MINUTE));
    };
    look();
    document.addEventListener('visibilitychange', look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);
  return minute;
}

/** A line across today at the time it is now. */
export function NowLine() {
  const minute = useMinute();
  return (
    <div className={css.now} style={{ top: `${(minute / DAY_MINUTES) * 100}%` }} data-now>
      <span className="sr-only">Now it is {clock(minute)}</span>
    </div>
  );
}
