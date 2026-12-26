import { Search } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { AreaDot, useCombobox } from '../../ui/index.ts';
import type { AreaId } from '../../../shared/types.ts';
import css from './run.module.css';

export interface Choice {
  key: string;
  title: ReactNode;
  detail: string;
  area: AreaId | null;
}

interface PickerProps {
  label: string;
  placeholder: string;
  /** Choices for a text. An empty text gets the best suggestions. */
  find: (query: string) => Choice[];
  /** Said above the list while nothing is typed. */
  suggested: string;
  none: string;
  onPick: (key: string) => void;
  onClose: () => void;
}

/** A search field with its results below it, for choosing one thing in a window. */
export function Picker({ label, placeholder, find, suggested, none, onPick, onClose }: PickerProps) {
  const [query, setQuery] = useState('');
  const choices = find(query);
  const box = useCombobox({ keys: choices.map(({ key }) => key), query, onPick });
  return (
    <div
      className={css.picker}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        // Only the list closes, not the window around it.
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <div className={css.search}>
        <Search size={16} strokeWidth={1.75} aria-hidden />
        <input aria-label={label} placeholder={placeholder} value={query} maxLength={200} autoFocus onChange={(event) => setQuery(event.target.value)} {...box.input} />
      </div>
      <div role="listbox" id={box.listId} aria-label={label} className={css.choices}>
        {!query.trim() && choices.length > 0 && (
          <div role="presentation" className={css.suggested}>
            {suggested}
          </div>
        )}
        {choices.map(({ key, title, detail, area }) => (
          <div key={key} {...box.option(key)} className={css.choice}>
            <AreaDot id={area} />
            <span className={css.choiceName}>{title}</span>
            <span className={css.choiceDetail}>{detail}</span>
          </div>
        ))}
        {!choices.length && <p className={css.none}>{none}</p>}
      </div>
    </div>
  );
}
