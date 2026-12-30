import { Copy, Mic } from 'lucide-react';
import { useState } from 'react';
import { targetsFor } from '../../../shared/body.ts';
import { addDays } from '../../../shared/dates.ts';
import { sumOf, type DayOfMeals } from '../../../shared/meals.ts';
import { weekdayOf } from '../../../shared/repeats.ts';
import { daysTrained, FULL_DAYS, nextAim, planOn, WEIGHT, writeLogged, type Training } from '../../../shared/training.ts';
import { cx } from '../../lib/cx.ts';
import { shortDay } from '../../lib/time.ts';
import { useToday } from '../../lib/useToday.ts';
import { copyMeals, followPlan, useBody, useLog, useMeals, usePlans } from '../../store/life.ts';
import { tell } from '../../store/tidy.ts';
import { useUi } from '../../store/ui.ts';
import { Button, Empty, NoteLink, Page, Row, Rows, Section, Segments } from '../../ui/index.ts';
import css from './fitness.module.css';

const LOGGED = 12;

/** The week of training, what to eat, and what was done. The coach in the conversation makes all of it. */
export default function Fitness() {
  const now = useToday();
  const plans = usePlans();
  const log = useLog();
  const meals = useMeals();
  const body = useBody();
  const targets = body && targetsFor(body);
  const active = plans.find((plan) => plan.active);
  const others = plans.filter((plan) => plan !== active);
  const eaten = meals.filter(({ day }) => day !== null && day >= addDays(now, -1)).toSorted((a, b) => a.day!.localeCompare(b.day!));
  const weights = log.filter(({ name }) => name === WEIGHT);
  const lifts = log.filter(({ name }) => name !== WEIGHT);
  const trained = daysTrained(log, now);
  const ask = (
    <Button variant="primary" icon={Mic} onClick={() => useUi.setState({ talk: true })}>
      Talk to your coach
    </Button>
  );
  return (
    <Page title="Fitness" intro="Your training, your food, and how it goes." actions={(active || meals.length > 0) && ask}>
      {!active && !meals.length && (
        <Empty title="No plan yet" actions={ask}>
          Say "Plan my workouts for four days a week" or "What should I eat tomorrow? We only have a cafeteria." Your weight and height make it fit you.
        </Empty>
      )}
      {(targets || weights.length > 0) && (
        <p className={css.facts}>
          {targets && `About ${targets.kcal.toLocaleString('en-GB')} kcal and ${targets.protein[0]} to ${targets.protein[1]} g of protein a day. `}
          {weights[0] && `Last weight: ${weights[0].sets[0]!.weight} ${weights[0].unit}, ${shortDay(weights[0].day)}. `}
          {trained > 0 && `Trained on ${trained} of the last 7 days.`}
        </p>
      )}
      {active && <Week key={active.path} plan={active} now={now} log={log} />}
      {eaten.map((day) => (
        <Food key={day.path} day={day} now={now} />
      ))}
      {others.length > 0 && (
        <Section title="Other plans" count={others.length}>
          <Rows label="Other plans">
            {others.map((plan) => (
              <Row
                key={plan.path}
                title={plan.title}
                detail={`${plan.days.filter(({ exercises }) => exercises.length).length} days a week`}
                note={plan.path}
                side={
                  <Button size="small" aria-label={`Follow ${plan.title}`} onClick={() => void tell(followPlan(plan))}>
                    Follow this one
                  </Button>
                }
              />
            ))}
          </Rows>
        </Section>
      )}
      {lifts.length > 0 && (
        <Section title="Done">
          <Rows label="Done">
            {lifts.slice(0, LOGGED).map((one) => (
              <Row key={`${one.path}:${one.line}`} title={one.name} detail={writeLogged(one).split(' | ')[2]} note={one.path} line={one.line} side={shortDay(one.day)} />
            ))}
          </Rows>
        </Section>
      )}
    </Page>
  );
}

function Week({ plan, now, log }: { plan: Training; now: string; log: ReturnType<typeof useLog> }) {
  const [day, setDay] = useState(String(weekdayOf(now)));
  // The next time this day comes.
  const date = [0, 1, 2, 3, 4, 5, 6].map((ahead) => addDays(now, ahead)).find((one) => String(weekdayOf(one)) === day)!;
  const planned = planOn(plan, date);
  return (
    <Section title={plan.title} action={<NoteLink path={plan.path}>Change the plan</NoteLink>}>
      <Segments label="Day" value={day} options={[1, 2, 3, 4, 5, 6, 0].map((one) => ({ value: String(one), label: FULL_DAYS[one]!.slice(0, 3) }))} onChange={setDay} />
      {planned?.exercises.length ? (
        <table className={css.table}>
          <caption>
            {FULL_DAYS[Number(day)]}: {planned.name}
          </caption>
          <thead>
            <tr>
              <th scope="col">Exercise</th>
              <th scope="col">Sets</th>
              <th scope="col">Reps</th>
              <th scope="col">Rest</th>
            </tr>
          </thead>
          <tbody>
            {planned.exercises.map((one, i) => {
              const aim = nextAim(one, log, addDays(date, 1));
              return (
                <tr key={i}>
                  <th scope="row">
                    {one.name}
                    {(one.note || aim) && <small>{[aim, one.note].filter(Boolean).join(' ')}</small>}
                  </th>
                  <td>{one.sets}</td>
                  <td>{one.reps}</td>
                  <td>{one.rest ? `${one.rest} s` : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className={css.rest}>{FULL_DAYS[Number(day)]} is a day of rest.</p>
      )}
    </Section>
  );
}

function Food({ day, now }: { day: DayOfMeals; now: string }) {
  const sum = sumOf(day.meals);
  const name = day.day === now ? 'Food today' : day.day === addDays(now, 1) ? 'Food tomorrow' : `Food on ${shortDay(day.day!)}`;
  const next = day.day! < now ? now : addDays(day.day!, 1);
  return (
    <Section title={name} action={<NoteLink path={day.path}>Change it</NoteLink>}>
      <p className={css.facts}>
        {sum.kcal.toLocaleString('en-GB')} kcal, {sum.protein} g protein, {sum.carbs} g carbs, {sum.fat} g fat
      </p>
      <div className={css.meals}>
        {day.meals.map((meal, i) => (
          <section key={i} aria-label={meal.name}>
            <h3>
              {meal.name}
              {meal.time && <span>{meal.time}</span>}
            </h3>
            <ul>
              {meal.foods.map((food, k) => (
                <li key={k}>
                  <span>{food.what}</span>
                  <span className={css.number}>{food.kcal} kcal</span>
                  <span className={cx(css.number, css.protein)}>{food.protein} g</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <Button size="small" icon={Copy} onClick={() => void tell(copyMeals(day, next))}>
        {next === now ? 'Eat the same today' : 'Eat the same the next day'}
      </Button>
    </Section>
  );
}
