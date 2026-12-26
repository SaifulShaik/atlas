import { useEffect, useState } from 'react';
import { today } from './time.ts';

const MINUTE = 60_000;

/** Today as YYYY-MM-DD. Stays right when midnight passes, or when the computer wakes up on another day. A hidden page does not look at the clock. */
export function useToday(): string {
  const [day, setDay] = useState(today);
  useEffect(() => {
    let timer = 0;
    const check = (): void => {
      setDay(today());
      clearInterval(timer);
      if (!document.hidden) timer = window.setInterval(check, MINUTE);
    };
    check();
    document.addEventListener('visibilitychange', check);
    addEventListener('focus', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      removeEventListener('focus', check);
    };
  }, []);
  return day;
}
