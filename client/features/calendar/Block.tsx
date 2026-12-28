import { Repeat, Users } from 'lucide-react';
import { partOn, type Thing } from '../../../shared/schedule.ts';
import { clock, DAY_MINUTES } from '../../../shared/times.ts';
import { cx } from '../../lib/cx.ts';
import { Check } from '../../ui/index.ts';
import css from './calendar.module.css';
import type { DraftTools } from './useDraft.ts';
import { detailOf, spoken } from './words.ts';

/** Shorter things are drawn as long as this, so that their name fits. */
export const SHORTEST = 24;

export interface BlockProps {
  thing: Thing;
  day: string;
  place: { column: number; of: number };
  tools: DraftTools;
  /** Null while a step cannot be ticked, because its day has not come. */
  onTick: ((done: boolean) => void) | null;
  onOpen: () => void;
}

/** An event is a filled box. A step of the routine has a broken line round it and a box to tick. */
export function Block({ thing, day, place, tools, onTick, onOpen }: BlockProps) {
  const part = partOn(thing, day)!;
  const length = Math.max(SHORTEST, (part.to ?? part.from) - part.from);
  const top = Math.min(part.from, DAY_MINUTES - SHORTEST);
  const isStep = thing.kind === 'step';
  const moving = tools.draft?.thing.key === thing.key;
  const detail = detailOf(thing);
  return (
    <div
      className={cx(css.block, isStep && css.step, isStep && thing.done && css.done, moving && css.moving, length < 40 && css.low)}
      style={{ top: `${(top / DAY_MINUTES) * 100}%`, height: `${(length / DAY_MINUTES) * 100}%`, left: `${(place.column / place.of) * 100}%`, width: `${100 / place.of}%` }}
      data-thing={thing.key}
      onPointerDown={(event) => tools.grab(event, thing, 'move')}
      onBlur={() => tools.onBlur(thing)}
    >
      <div className={css.box}>
        {thing.kind === 'step' && onTick && <Check label={`Done: ${thing.title}`} checked={thing.done} onPointerDown={(event) => event.stopPropagation()} onChange={(event) => onTick(event.target.checked)} />}
        <button type="button" className={css.open} data-open aria-label={spoken(thing)} title={spoken(thing)} onKeyDown={(event) => tools.onKeyDown(event, thing)} onClick={() => !tools.wasDragged() && onOpen()}>
          <span>
            <span className={css.time}>{clock(thing.start!)}</span> <span className={css.name}>{thing.title}</span> {thing.kind === 'event' && thing.event.meeting && <Users size={12} strokeWidth={2} aria-hidden />}{' '}
            {thing.kind === 'event' && thing.event.repeat && <Repeat size={12} strokeWidth={2} aria-hidden />}
            {detail && length >= 40 && <span className={css.detail}>{detail}</span>}
          </span>
        </button>
      </div>
      <span className={css.stretch} aria-hidden onPointerDown={(event) => tools.grab(event, thing, 'stretch')} />
    </div>
  );
}
