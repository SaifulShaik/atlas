import { useEffect, useState } from 'react';
import { dueCheckIn, type CheckIn } from '../../../shared/talk/checkin.ts';
import { minutesOf } from '../../../shared/times.ts';
import { useUi } from '../../store/ui.ts';
import { useSettings } from '../../store/vault.ts';
import { Button } from '../../ui/index.ts';
import { FIRST, isChecked, setChecked } from './checkin.ts';
import css from './talk.module.css';

/** The check-in that waits right now. Looks at the clock only when the next one begins, and never while the page is hidden. */
function useDue(): [CheckIn | null, () => void] {
  const { morning, evening } = useSettings().talk;
  const [due, setDue] = useState<CheckIn | null>(null);
  const [looked, look] = useState(0);
  useEffect(() => {
    let timer = 0;
    const check = (): void => {
      clearTimeout(timer);
      const now = new Date();
      const found = dueCheckIn({ morning, evening }, minutesOf(now), isChecked);
      setDue(found.due);
      if (document.hidden) return;
      // Without anything left today, the next day begins at midnight.
      const minutes = (found.next ?? 24 * 60) - minutesOf(now);
      timer = window.setTimeout(check, minutes * 60_000 - now.getSeconds() * 1000 + 500);
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [morning, evening, looked]);
  return [due, () => look((count) => count + 1)];
}

/** Quietly offers to talk about the day. It never listens by itself. */
export default function CheckInHint() {
  const [due, look] = useDue();
  if (!due) return null;
  return (
    <section className={css.hint} aria-label="Check-in">
      <p role="status">{due === 'morning' ? 'Good morning. Shall we look at the day?' : FIRST.evening}</p>
      <Button size="small" onClick={() => useUi.setState({ talk: due })}>
        Talk about it
      </Button>
      <Button
        size="small"
        variant="quiet"
        onClick={() => {
          setChecked(due);
          look();
        }}
      >
        Not today
      </Button>
    </section>
  );
}
