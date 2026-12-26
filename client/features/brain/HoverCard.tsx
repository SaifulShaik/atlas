import { nextPayment } from '../../../shared/subscriptions.ts';
import { dueLabel, today } from '../../lib/time.ts';
import { SEVERITY } from '../../store/defects.ts';
import { useDefects, useSubscriptions } from '../../store/records.ts';
import { useNote, useArea, useGraph } from '../../store/vault.ts';
import { AreaDot, TimeAgo } from '../../ui/index.ts';
import css from './brain.module.css';
import { isSkill } from './skills.ts';
import type { BrainNode, Mark } from './types.ts';

export interface Hover {
  node: BrainNode;
  at: { x: number; y: number };
}

const WIDTH = 256;
const HEIGHT = 132;
const AWAY = 16;

/** Says in words what the form of the mark means. */
function Stands({ path, mark }: { path: string; mark: Mark }) {
  const defect = useDefects().find((one) => one.path === path);
  const sub = useSubscriptions().find((one) => one.path === path);
  const due = sub && nextPayment(sub, today());
  if (mark === 'defect' && defect) return <span className={css.facts}>{`${SEVERITY[defect.severity]}${defect.status === 'fixing' ? ', being fixed' : ''}${defect.component ? ` · ${defect.component}` : ''}`}</span>;
  return sub ? <span className={css.facts}>{['Subscription', due && `${sub.status === 'trial' ? 'trial ends' : 'paid'} ${dueLabel(due)}`].filter(Boolean).join(', ')}</span> : null;
}

/** What the note under the pointer is about. Only a picture for the eye: the same facts are in the panel. */
export function HoverCard({ hover: { node, at }, width, height }: { hover: Hover; width: number; height: number }) {
  const note = useNote(node.id);
  const area = useArea(node.area);
  const links = useGraph().degree(node.id);
  const left = at.x + AWAY + WIDTH < width ? at.x + AWAY : Math.max(8, at.x - AWAY - WIDTH);
  const top = Math.min(Math.max(8, at.y - 20), Math.max(8, height - HEIGHT));
  return (
    <div className={css.card} style={{ left, top, width: WIDTH }} aria-hidden>
      <strong className="truncate">{node.title}</strong>
      {node.mark && <Stands path={node.id} mark={node.mark} />}
      {isSkill(node.id) ? (
        <span className={css.facts}>Skill</span>
      ) : (
        <span className={css.facts}>
          <AreaDot id={node.area} />
          {area?.name ?? 'Not sorted yet'}
          <span>{links === 1 ? '1 link' : `${links} links`}</span>
          {note && <TimeAgo time={note.modified} />}
        </span>
      )}
      {note?.excerpt && <p>{note.excerpt}</p>}
    </div>
  );
}
