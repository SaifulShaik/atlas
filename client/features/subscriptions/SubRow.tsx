import { Check, MoreHorizontal } from 'lucide-react';
import { daysBetween } from '../../../shared/dates.ts';
import { money } from '../../../shared/money.ts';
import { lastCancelDay, nextPayment, priceText, type Subscription } from '../../../shared/subscriptions.ts';
import { cx } from '../../lib/cx.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { dueLabel, shortDay } from '../../lib/time.ts';
import { cancelSubscription, markPaid, setUnused, useAgain } from '../../store/subscriptions.ts';
import { openNote } from '../../store/tabs.ts';
import { tell, trashQuietly } from '../../store/tidy.ts';
import { useSettings } from '../../store/vault.ts';
import { AreaDot, Button, IconButton, Menu, Row } from '../../ui/index.ts';
import css from './subscriptions.module.css';

/** A last day to cancel is worth a word when it is this close. */
const CANCEL_SOON = 30;

/** What there is to know, the most pressing first. */
function factsOf(sub: Subscription, now: string): string[] {
  const { next, status, oldPrice, priceSince, price, currency, owner, category } = sub;
  const cancel = lastCancelDay(sub, now);
  return [
    status === 'active' && next !== null && next < now ? `Was due ${shortDay(next)}` : null,
    cancel && daysBetween(now, cancel) <= CANCEL_SOON ? `Cancel by ${dueLabel(cancel, now)}` : null,
    priceText(sub) ?? 'No price',
    oldPrice !== null && price !== null && oldPrice !== price ? `${money(oldPrice, currency)} until ${priceSince ? shortDay(priceSince) : 'lately'}` : null,
    category,
    owner,
  ].filter((fact) => fact !== null);
}

export function SubRow({ sub, now, onEdit }: { sub: Subscription; now: string; onEdit: (sub: Subscription) => void }) {
  const lead = useSettings().reminders.days;
  const ended = sub.status === 'cancelled';
  const due = nextPayment(sub, now);
  const soon = due !== null && daysBetween(now, due) <= (sub.remindDays ?? lead);
  const { link } = sub;
  return (
    <Row
      className={css.row}
      lead={<AreaDot id={sub.area} />}
      title={sub.title}
      detail={factsOf(sub, now).join(' · ')}
      note={sub.path}
      side={
        <>
          {!ended && <span className={cx(css.due, soon && css.soon)}>{due ? dueLabel(due, now) : 'No date'}</span>}
          {ended ? (
            <Button size="small" onClick={() => void tell(useAgain(sub))}>
              Use again
            </Button>
          ) : (
            <Button size="small" icon={Check} aria-label={`Mark ${sub.title} as paid`} onClick={() => (sub.next && sub.every ? void tell(markPaid(sub)) : onEdit(sub))}>
              Paid
            </Button>
          )}
          <Menu
            label={sub.title}
            align="end"
            entries={[
              { label: 'Change…', run: () => onEdit(sub) },
              { label: 'Open the note', run: () => openNote(sub.path) },
              link !== null && { label: 'Open its page', detail: new URL(link).hostname, run: () => window.open(link, '_blank', 'noopener,noreferrer') },
              '-',
              !ended && { label: sub.unused ? 'It is used' : 'Nobody uses it', run: () => void tell(setUnused(sub, !sub.unused)) },
              !ended && { label: 'I cancelled it', run: () => void tell(cancelSubscription(sub)) },
              !ON_PHONE && { label: 'Move to the trash', run: () => void tell(trashQuietly(sub.path)) },
            ]}
          >
            <IconButton label={`More for ${sub.title}`} icon={MoreHorizontal} size="small" />
          </Menu>
        </>
      }
    />
  );
}
