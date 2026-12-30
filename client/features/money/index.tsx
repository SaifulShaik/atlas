import { Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { byCategory, CATEGORIES, categoryOf, saySpent, spanNamed, sums, within, type Category } from '../../../shared/expenses.ts';
import { money, readAmount } from '../../../shared/money.ts';
import { totalsOf } from '../../../shared/subscriptions.ts';
import { shortDay } from '../../lib/time.ts';
import { useToday } from '../../lib/useToday.ts';
import { addExpenses, homeCurrency, removeExpense, useExpenses } from '../../store/life.ts';
import { useSubscriptions } from '../../store/records.ts';
import { tell } from '../../store/tidy.ts';
import { A, Button, Empty, IconButton, Page, Row, Rows, Section, Segments, Select, TextField } from '../../ui/index.ts';
import css from './money.module.css';

const SPANS = [
  { value: 'this week', label: 'Week' },
  { value: 'this month', label: 'Month' },
  { value: 'last month', label: 'Last month' },
  { value: 'this year', label: 'Year' },
];
const MOST = 100;

/** What was spent once, and what is paid again and again beside it. */
export default function Money() {
  const now = useToday();
  const all = useExpenses();
  const subs = useSubscriptions();
  const [name, setName] = useState('this month');
  const span = spanNamed(name, now)!;
  const list = useMemo(() => within(all, spanNamed(name, now)!), [all, name, now]);
  const totals = sums(list);
  const paid = totalsOf(subs).totals;

  return (
    <Page title="Money" intro="What you spent, and what it went to.">
      <AddExpense now={now} />
      {!all.length ? (
        <Empty title="No expenses yet">Add one above, or say "I spent 12 dollars on lunch". Atlas can also look for receipts in a mailbox that you name.</Empty>
      ) : (
        <>
          <Segments label="Time" value={name} options={SPANS} onChange={setName} />
          <section className={css.totals} aria-label="What you spent">
            {totals.length ? totals.map(({ currency, amount }) => <strong key={currency ?? ''}>{money(amount, currency)}</strong>) : <p>{saySpent(all, span, null)}</p>}
            {paid.length > 0 && (
              <p>
                <A to={{ view: 'subscriptions' }}>Subscriptions</A> come on top: {paid.map(({ month, currency }) => money(month, currency)).join(' and ')} a month.
              </p>
            )}
          </section>
          {totals.map(({ currency, amount }) => (
            <Section key={currency ?? ''} title={totals.length > 1 ? `What it went to, in ${currency ?? 'no currency'}` : 'What it went to'}>
              <ul className={css.kinds}>
                {byCategory(list, currency).map((kind) => (
                  <li key={kind.category}>
                    <span>{kind.category}</span>
                    <span className={css.bar} aria-hidden>
                      <span style={{ inlineSize: `${Math.max(1, (kind.amount / amount) * 100)}%` }} />
                    </span>
                    <span className={css.amount}>{money(kind.amount, currency)}</span>
                  </li>
                ))}
              </ul>
            </Section>
          ))}
          {list.length > 0 && (
            <Section title="Expenses" count={list.length}>
              <Rows label="Expenses">
                {list.slice(0, MOST).map((one) => (
                  <Row
                    key={`${one.path}:${one.line}`}
                    title={one.what}
                    detail={`${one.category} · ${shortDay(one.day)}`}
                    note={one.path}
                    line={one.line}
                    side={
                      <>
                        <span className={css.amount}>{money(one.amount, one.currency)}</span>
                        <IconButton label={`Remove ${one.what}`} icon={Trash2} size="small" onClick={() => void tell(removeExpense(one))} />
                      </>
                    }
                  />
                ))}
              </Rows>
              {list.length > MOST && <p className={css.more}>These are the latest {MOST}. The rest is in the notes in the folder Money.</p>}
            </Section>
          )}
        </>
      )}
    </Page>
  );
}

function AddExpense({ now }: { now: string }) {
  const [what, setWhat] = useState('');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState('');
  const [kind, setKind] = useState<Category | ''>('');
  const [problem, setProblem] = useState<string>();
  const add = async (): Promise<void> => {
    const read = readAmount(amount);
    if (!read?.value) return setProblem('Write a number, such as 12.50.');
    setProblem(undefined);
    const done = await tell(
      addExpenses([{ day: day || now, what: what.trim(), amount: read.value, currency: read.currency ?? homeCurrency(), category: kind || categoryOf(what) }]).then(({ added, path, undo }) => ({ message: added.length ? `Added "${what.trim()}".` : 'That is written down already.', path, undo })),
    );
    if (!done) return;
    setWhat('');
    setAmount('');
    setKind('');
  };
  return (
    <form
      className={css.add}
      aria-label="Add an expense"
      onSubmit={(event) => {
        event.preventDefault();
        void add();
      }}
    >
      <TextField label="What for" value={what} maxLength={80} placeholder="Lunch" autoComplete="off" onChange={({ target }) => setWhat(target.value)} />
      <TextField label="Amount" value={amount} inputMode="decimal" placeholder="12.50" autoComplete="off" error={problem} onChange={({ target }) => setAmount(target.value)} />
      <Select label="Kind" value={kind} onChange={({ target }) => setKind(target.value as Category | '')}>
        <option value="">{what.trim() ? categoryOf(what) : 'By its name'}</option>
        {CATEGORIES.map((one) => (
          <option key={one}>{one}</option>
        ))}
      </Select>
      <TextField label="Day" type="date" value={day || now} max={now} onChange={({ target }) => setDay(target.value)} />
      <Button type="submit" variant="primary" disabled={!what.trim() || !amount.trim()}>
        Add
      </Button>
    </form>
  );
}
