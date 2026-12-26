import { useState } from 'react';
import type { Noticed as Found } from '../../../shared/noticed.ts';
import { titleOf } from '../../../shared/paths.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { isNoticedKey, keepNoticed, leaveNoticed, useNoticed } from '../../store/defects.ts';
import { leaveEnds, tell, useLeftKeys } from '../../store/tidy.ts';
import { toast } from '../../store/ui.ts';
import { AreaDot, Button, Row, Rows, Section } from '../../ui/index.ts';
import css from './defects.module.css';

/** More than this at once would be nagging. */
const FEW = 5;

/** What the rules in shared/noticed.ts found. Nothing here is a defect before somebody says so. */
export function Noticed({ now }: { now: string }) {
  const found = useNoticed(now);
  const keys = useLeftKeys();
  const left = ON_PHONE ? [] : [...(keys ?? [])].filter(isNoticedKey);
  const [all, setAll] = useState(false);
  if (!found || (!found.length && !left.length)) return null;
  return (
    <Section title="Atlas noticed" count={found.length} className={css.noticed}>
      <p className={css.about}>Found by simple rules on this computer, only from your notes. {ON_PHONE ? 'Keep or leave them on your computer.' : 'Keep what is true and leave the rest.'}</p>
      {found.length > 0 && (
        <Rows label="Atlas noticed">
          {(all ? found : found.slice(0, FEW)).map((one) => (
            <Line key={one.id} one={one} />
          ))}
        </Rows>
      )}
      {found.length > FEW && !all && (
        <Button variant="quiet" size="small" onClick={() => setAll(true)}>
          Show all {found.length}
        </Button>
      )}
      {left.length > 0 && (
        <p className={css.left}>
          <button type="button" onClick={() => void leaveEnds({ remove: left }).catch(() => toast('That did not work. Try again.', { kind: 'error' }))}>
            Show again what I left
          </button>
        </p>
      )}
    </Section>
  );
}

function Line({ one }: { one: Found }) {
  const { title, why, area, things } = one;
  const first = things.find(({ path }) => path !== null);
  const names = [...new Set(things.flatMap(({ path }) => (path ? titleOf(path) : [])))];
  return (
    <Row
      className={css.row}
      lead={<AreaDot id={area} />}
      title={title}
      detail={<span title={names.join(', ')}>{why}</span>}
      note={first?.path ?? undefined}
      line={first?.line}
      side={!ON_PHONE &&
        <>
          <Button size="small" aria-label={`Keep as a defect: ${title}`} onClick={() => void tell(keepNoticed(one))}>
            Keep it
          </Button>
          <Button variant="quiet" size="small" aria-label={`Leave: ${title}`} onClick={() => void tell(leaveNoticed(one))}>
            Leave it
          </Button>
        </>
      }
    />
  );
}
