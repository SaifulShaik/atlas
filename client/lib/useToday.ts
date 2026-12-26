import { useEffect, useState } from 'react';
import { today } from './time.ts';

const MINUTE = 60_000;

/** Today as YYYY-MM-DD. Stays right when midnight passes, or when the computer wakes up on another day. */
export function useToday(): string {
  const [day, setDay] = useState(today);
  useEffect(() => {
    const check = (): void => setDay(today());
    const timer = setInterval(check, MINUTE);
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
