import { CircleAlert, CircleCheck, CircleDashed } from 'lucide-react';
import { useState } from 'react';
import type { Check } from '../../../shared/talk/checkup.ts';
import { Button } from '../../ui/index.ts';
import css from './settings.module.css';

const LOOK = { works: { icon: CircleCheck, words: 'Works' }, off: { icon: CircleDashed, words: 'Off' }, broken: { icon: CircleAlert, words: 'Needs you' } };

/** What works, what is off, and what needs somebody. */
export function CheckupSettings() {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [isBusy, setBusy] = useState(false);
  const look = async (): Promise<void> => {
    setBusy(true);
    setChecks(await (await import('../talk/checkup.ts')).checkAll());
    setBusy(false);
  };
  return (
    <div className={css.item}>
      <h3>Is everything working?</h3>
      <p>Looks at all that Atlas needs, and says what to do about the rest. It uses no tokens. You can also just ask.</p>
      <Button size="small" busy={isBusy} onClick={() => void look()}>
        {checks ? 'Check again' : 'Check now'}
      </Button>
      {checks && (
        <ul className={css.checks} aria-label="What works">
          {checks.map(({ name, state, text }) => {
            const { icon: Icon, words } = LOOK[state];
            return (
              <li key={name} data-state={state}>
                <Icon size={18} strokeWidth={1.75} aria-hidden />
                <span>
                  <strong>{name}</strong>
                  <em>{words}</em>
                  <small>{text}</small>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
