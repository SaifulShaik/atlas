import { ChevronRight, ClipboardPaste, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { money } from '../../../shared/money.ts';
import { unreadable } from '../../../shared/records.ts';
import { soonestFirst, totalsOf, type Subscription } from '../../../shared/subscriptions.ts';
import { useToday } from '../../lib/useToday.ts';
import { plural } from '../../lib/words.ts';
import { useSubscriptions } from '../../store/records.ts';
import { useNotes } from '../../store/vault.ts';
import { Button, Empty, NoteLink, Page, Problem, Rows, Section } from '../../ui/index.ts';
import { SubscriptionForm } from './Form.tsx';
import { ImportList } from './Import.tsx';
import css from './subscriptions.module.css';
import { SubRow } from './SubRow.tsx';

type Open = { kind: 'form'; sub?: Subscription } | { kind: 'list' } | null;

export default function Subscriptions() {
  const now = useToday();
  const subs = useSubscriptions();
  const [open, setOpen] = useState<Open>(null);
  const [showEnded, setShowEnded] = useState(false);
  const { next, trials, unused, ended } = useMemo(() => {
    const sorted = [...subs].sort(soonestFirst(now));
    const active = sorted.filter(({ status }) => status === 'active');
    return { next: active.filter((sub) => !sub.unused), unused: active.filter((sub) => sub.unused), trials: sorted.filter(({ status }) => status === 'trial'), ended: sorted.filter(({ status }) => status === 'cancelled') };
  }, [subs, now]);
  const close = (): void => setOpen(null);
  const rows = (list: Subscription[], label: string) => (
    <Rows label={label}>
      {list.map((sub) => (
        <SubRow key={sub.path} sub={sub} now={now} onEdit={(one) => setOpen({ kind: 'form', sub: one })} />
      ))}
    </Rows>
  );
  const buttons = (
    <>
      <Button icon={ClipboardPaste} onClick={() => setOpen({ kind: 'list' })}>
        Paste a list
      </Button>
      <Button variant="primary" icon={Plus} onClick={() => setOpen({ kind: 'form' })}>
        Add a subscription
      </Button>
    </>
  );

  return (
    <Page title="Subscriptions" intro="Everything that is paid again and again." actions={subs.length > 0 && buttons}>
      <Unread />
      {!subs.length && (
        <Empty title="No subscriptions yet" actions={<div className={css.buttons}>{buttons}</div>}>
          Add what you pay every month or year. Atlas says what comes next, what it all costs, and when to cancel.
        </Empty>
      )}
      <Totals subs={subs} />
      {next.length > 0 && (
        <Section title="Paid next" count={next.length}>
          {rows(next, 'Paid next')}
        </Section>
      )}
      {trials.length > 0 && (
        <Section title="Trials that end" count={trials.length}>
          {rows(trials, 'Trials that end')}
        </Section>
      )}
      {unused.length > 0 && (
        <Section title="Not used, still paid" count={unused.length}>
          {rows(unused, 'Not used, still paid')}
        </Section>
      )}
      {ended.length > 0 && (
        <Section
          title="Ended"
          count={ended.length}
          action={
            <Button variant="quiet" size="small" icon={ChevronRight} aria-expanded={showEnded} className={css.fold} onClick={() => setShowEnded(!showEnded)}>
              {showEnded ? 'Hide' : 'Show'}
            </Button>
          }
        >
          {showEnded && rows(ended, 'Ended')}
        </Section>
      )}
      {open?.kind === 'form' && <SubscriptionForm sub={open.sub} currency={totalsOf(subs).totals[0]?.currency ?? null} onClose={close} />}
      {open?.kind === 'list' && <ImportList onClose={close} />}
    </Page>
  );
}

/** One line for each currency. They are never added together. */
function Totals({ subs }: { subs: Subscription[] }) {
  const { totals, left } = useMemo(() => totalsOf(subs), [subs]);
  if (!totals.length && !left.length) return null;
  return (
    <section className={css.totals} aria-label="What it costs">
      {totals.map(({ currency, month, year }) => (
        <p key={currency ?? ''}>
          <strong>{money(month, currency)}</strong> a month, {money(year, currency)} a year{currency === null && ' without a currency'}
        </p>
      ))}
      {left.length > 0 && <p className={css.left}>{plural(left.length, 'subscription')} not counted: no price, or how often is missing.</p>}
    </section>
  );
}

/** Notes among the others that Atlas cannot read. Without this they would just be missing. */
function Unread() {
  const notes = useNotes();
  const broken = useMemo(() => unreadable(notes.values(), 'Subscriptions'), [notes]);
  return broken.map(({ path, title }) => (
    <Problem key={path} action={<NoteLink path={path}>Open the note</NoteLink>}>
      "{title}" is missing here. The lines at its top cannot be read.
    </Problem>
  ));
}
