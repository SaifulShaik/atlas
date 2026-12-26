import { DEFECT_STATUS, type Defect } from '../../../shared/defects.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { shortDay } from '../../lib/time.ts';
import { openNote } from '../../store/tabs.ts';
import { SEVERITY, setSeverity, setStatus, STATUS } from '../../store/defects.ts';
import { tell, trashQuietly } from '../../store/tidy.ts';
import { Menu, Row } from '../../ui/index.ts';
import css from './defects.module.css';

/** One, two or three diamonds. The word next to them says the same. */
export const Diamonds = ({ count }: { count: number }) => (
  <span className={css.diamonds} aria-hidden>
    {Array.from({ length: count }, (_, i) => (
      <i key={i} />
    ))}
  </span>
);

export function DefectRow({ defect }: { defect: Defect }) {
  const { path, title, severity, status, nextStep, found, solved } = defect;
  const facts = status === 'solved' ? [solved && `Solved ${shortDay(solved)}`] : [nextStep && `Next: ${nextStep}`, found && `Found ${shortDay(found)}`];
  return (
    <Row
      className={css.row}
      title={title}
      detail={facts.filter(Boolean).join(' · ') || undefined}
      note={path}
      side={
        <span className={css.states} data-defect={path}>
          <Menu label="How bad is it?" align="end" entries={([3, 2, 1] as const).map((one) => ({ label: SEVERITY[one], leading: <Diamonds count={one} />, keys: String(one), checked: one === severity, run: () => void tell(setSeverity(defect, one)) }))}>
            <button type="button" className={css.state} aria-label={`${SEVERITY[severity]}. Change how bad "${title}" is`}>
              <Diamonds count={severity} />
              {SEVERITY[severity]}
            </button>
          </Menu>
          <Menu
            label="How far is it?"
            align="end"
            entries={[
              ...DEFECT_STATUS.map((one) => ({ label: STATUS[one], keys: one[0], checked: one === status, run: () => void tell(setStatus(defect, one)) })),
              '-',
              { label: 'Open the note', run: () => openNote(path) },
              !ON_PHONE && { label: 'Move to the trash', run: () => void tell(trashQuietly(path)) },
            ]}
          >
            <button type="button" className={css.state} aria-label={`${STATUS[status]}. Change how far "${title}" is`}>
              {STATUS[status]}
            </button>
          </Menu>
        </span>
      }
    />
  );
}
