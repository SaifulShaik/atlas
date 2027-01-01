import { addDays, toDay } from '../../../shared/dates.ts';
import { nextPayment } from '../../../shared/subscriptions.ts';
import type { DayFacts } from '../../../shared/talk/briefing.ts';
import { sayDay } from '../../../shared/talk/words.ts';
import { minutesOf } from '../../../shared/times.ts';
import { whatIsOn } from '../../../shared/schedule.ts';
import { daysTrained, planOn } from '../../../shared/training.ts';
import { load } from '../../lib/storage.ts';
import { calendarOf } from '../../store/calendar.ts';
import { logOf, mealsOf, plansOf } from '../../store/life.ts';
import { useOutside } from '../../store/outside.ts';
import { subscriptionsOf } from '../../store/records.ts';
import type { useVault } from '../../store/vault.ts';

type State = ReturnType<typeof useVault.getState>;

/** Everything the notes say about a day, for the view and for what Atlas says about it. */
export function factsOf(state: State, at: Date): DayFacts {
  const today = toDay(at);
  const world = calendarOf(state, today);
  const plan = plansOf(state).find(({ active }) => active);
  return {
    minutes: minutesOf(at),
    name: load('my-name', ''),
    things: whatIsOn(world, today).filter((thing) => thing.kind !== 'step' || thing.day === today),
    late: [...world.tasks].filter(([day]) => day < today).sort(([a], [b]) => a.localeCompare(b)).flatMap(([, tasks]) => tasks.map(({ text }) => text)),
    due: (world.tasks.get(today) ?? []).map(({ text }) => text),
    training: planOn(plan, today),
    hasPlan: !!plan,
    trained: daysTrained(logOf(state), today),
    outside: useOutside.getState(),
    meals: mealsOf(state).find(({ day }) => day === today)?.meals ?? [],
    paying: subscriptionsOf(state).flatMap((sub) => {
      const day = sub.status === 'cancelled' ? null : nextPayment(sub, today);
      return day !== null && day <= addDays(today, 1) ? [{ title: sub.title, when: sayDay(day, today) }] : [];
    }),
  };
}
