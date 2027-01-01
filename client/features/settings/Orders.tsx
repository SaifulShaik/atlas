import { useEffect, useState } from 'react';
import { sayWhen } from '../../../shared/talk/orders.ts';
import { loadOrders, putOrders, useOrders } from '../../store/orders.ts';
import { attempt } from '../../store/actions.ts';
import { Button, Check } from '../../ui/index.ts';
import css from './settings.module.css';

/** What Atlas does by itself. New ones are made by saying them. */
export function OrderSettings() {
  const { orders } = useOrders();
  const [running, setRunning] = useState<string | null>(null);
  useEffect(() => void loadOrders().catch(() => {}), []);
  return (
    <div className={css.item}>
      <h3>By itself</h3>
      <p>Say "Every weekday at 8, check my school email for anything new" or "Every morning at 7:30, tell me my day". Atlas only looks and tells: it sends, buys and changes nothing while you are away. What it finds is also in the note of the day. It works while the app is open, and catches up when your Mac was asleep.</p>
      {orders.length > 0 && (
        <ul className={css.setups}>
          {orders.map((order) => (
            <li key={order.id}>
              <span>
                <strong>{order.say}</strong>
                <small>{sayWhen(order).replace(/^e/, 'E')}</small>
                {order.last && <small>Last time: {order.last.length > 160 ? `${order.last.slice(0, 160)}…` : order.last}</small>}
                <label className={css.aloud}>
                  <Check label={`Say it out loud: ${order.say}`} checked={order.aloud} onChange={({ target: { checked: aloud } }) => void attempt(() => putOrders((all) => all.map((one) => (one.id === order.id ? { ...one, aloud } : one))))} />
                  <span aria-hidden>Say it out loud</span>
                </label>
              </span>
              <span className={css.pair}>
                <Button
                  size="small"
                  busy={running === order.id}
                  disabled={running !== null}
                  aria-label={`Do it now: ${order.say}`}
                  onClick={() => {
                    setRunning(order.id);
                    void attempt(async () => (await import('../talk/orders.ts')).runOrder(order)).finally(() => setRunning(null));
                  }}
                >
                  Do it now
                </Button>
                <Button size="small" variant="quiet" aria-label={`Remove: ${order.say}`} onClick={() => void attempt(() => putOrders((all) => all.filter(({ id }) => id !== order.id)))}>
                  Remove
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
