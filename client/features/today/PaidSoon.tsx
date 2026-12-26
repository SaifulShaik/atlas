import { useMemo } from 'react';
import { dueSoon } from '../../../shared/subscriptions.ts';
import { dueLabel } from '../../lib/time.ts';
import { useSubscriptions } from '../../store/records.ts';
import { useSettings } from '../../store/vault.ts';
import { A, Row, Rows, Section } from '../../ui/index.ts';

/** Payments, ends of trials and last days to cancel whose reminder has come. */
export function PaidSoon({ now }: { now: string }) {
  const subs = useSubscriptions();
  const { days } = useSettings().reminders;
  const soon = useMemo(() => dueSoon(subs, now, days), [subs, now, days]);
  if (!soon.length) return null;
  return (
    <Section title="Paid soon" count={soon.length} action={<A to={{ view: 'subscriptions' }}>All subscriptions</A>}>
      <Rows label="Paid soon">
        {soon.map(({ id, path, name, kind, amount, date }) => (
          <Row key={id} note={path} title={name} detail={[{ payment: 'Payment', trial: 'The trial ends', cancel: 'Last day to cancel' }[kind], amount].filter(Boolean).join(' · ')} side={dueLabel(date, now)} />
        ))}
      </Rows>
    </Section>
  );
}
