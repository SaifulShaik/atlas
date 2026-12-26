import { useMemo } from 'react';
import type { Defect } from '../../../shared/defects.ts';
import type { AreaId, BrainRegion } from '../../../shared/types.ts';
import { cx } from '../../lib/cx.ts';
import { shownDefects } from '../../store/records.ts';
import { isTemplate, useNotes, useSettings, useVault } from '../../store/vault.ts';
import { defectCount, useKind } from '../../store/workspaces.ts';
import { Dot, Tip } from '../../ui/index.ts';
import css from './brain.module.css';

interface Props {
  /** The area that stays lit. */
  kept: AreaId | null;
  onKeep: (id: AreaId | null) => void;
  /** The area under the pointer or with the focus. */
  onNear: (region: BrainRegion | null) => void;
}

/** The worst ones by name, for the tooltip. */
const namesOf = (defects: Defect[]): string => [...defects.slice(0, 3).map(({ title }) => title), ...(defects.length > 3 ? [`${defects.length - 3} more`] : [])].join(', ');

/** One line for each lobe. Pointing at it lights the lobe, choosing it lists its notes. */
export function Areas({ kept, onKeep, onNear }: Props) {
  const notes = useNotes();
  const settings = useSettings();
  const kind = useKind();
  const defects = useVault((state) => shownDefects(state));
  const counts = useMemo(() => {
    const result = new Map<AreaId | null, number>();
    for (const { path, area } of notes.values()) if (!isTemplate(path, settings)) result.set(area, (result.get(area) ?? 0) + 1);
    return result;
  }, [notes, settings]);
  return (
    <ul className={css.areas} aria-label="Areas">
      {settings.areas.map(({ id, name, hue, region }) => {
        const count = counts.get(id) ?? 0;
        const wrong = defects.get(id) ?? [];
        const button = (
          <button
            type="button"
            aria-pressed={id === kept}
            aria-label={`${name}, ${count === 1 ? '1 note' : `${count} notes`}${wrong.length ? `, ${defectCount(wrong.length, kind)}` : ''}`}
            className={cx(id === kept && css.kept)}
            onPointerEnter={(event) => event.pointerType === 'mouse' && onNear(region)}
            onPointerLeave={() => onNear(null)}
            onFocus={(event) => event.currentTarget.matches(':focus-visible') && onNear(region)}
            onBlur={() => onNear(null)}
            onClick={() => onKeep(id === kept ? null : id)}
          >
            <Dot hue={hue} />
            <span className="truncate">{name}</span>
            {wrong.length > 0 && (
              <span className={css.wrong}>
                <i />
                {wrong.length}
              </span>
            )}
            <span className="num">{count}</span>
          </button>
        );
        return (
          <li key={id}>
            {wrong.length ? (
              <Tip side="right" text={namesOf(wrong)}>
                {button}
              </Tip>
            ) : (
              button
            )}
          </li>
        );
      })}
    </ul>
  );
}
