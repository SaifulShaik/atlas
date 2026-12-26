import { Search as SearchIcon, X } from 'lucide-react';
import { useMemo, useRef } from 'react';
import { makeFinder, type Found } from '../../../shared/fuzzy.ts';
import { useNotes } from '../../store/vault.ts';
import { AreaDot, IconButton, Marked, useCombobox } from '../../ui/index.ts';
import css from './search.module.css';
import type { BrainNode } from './types.ts';

/** More would only push the good ones out of sight. */
const SHOWN = 30;

/** Finds notes by name. Returns null while nothing is typed. */
export function useNoteSearch(query: string, nodes: BrainNode[]): Found<BrainNode>[] | null {
  const notes = useNotes();
  const find = useMemo(
    () =>
      makeFinder(nodes, (node) => {
        const note = notes.get(node.id);
        return { name: node.title, also: note?.aliases, place: note?.folder, time: note?.modified };
      }),
    [nodes, notes],
  );
  return useMemo(() => (query.trim() ? find(query) : null), [find, query]);
}

interface Props {
  query: string;
  setQuery: (query: string) => void;
  hits: Found<BrainNode>[] | null;
  onPick: (id: string) => void;
}

/** The field above the brain. What matches also lights up in the brain itself. */
export function Search({ query, setQuery, hits, onPick }: Props) {
  const field = useRef<HTMLInputElement>(null);
  const shown = hits?.slice(0, SHOWN) ?? [];
  const box = useCombobox({
    keys: shown.map(({ item }) => item.id),
    query,
    onPick: (id) => {
      setQuery('');
      onPick(id);
    },
  });
  const open = !!query.trim();
  return (
    <div className={css.search} role="search">
      <div className={css.field}>
        <SearchIcon size={16} strokeWidth={1.75} aria-hidden />
        <input ref={field} aria-label="Find a note" placeholder="Find a note" maxLength={200} value={query} onChange={(event) => setQuery(event.target.value)} {...box.input} aria-expanded={open} />
        {query && (
          <IconButton
            label="Clear"
            icon={X}
            size="small"
            onClick={() => {
              setQuery('');
              field.current?.focus();
            }}
          />
        )}
      </div>
      <div role="listbox" id={box.listId} aria-label="Notes" className={css.list} hidden={!open || !shown.length}>
        {shown.map(({ item, ranges, also }) => (
          <div key={item.id} {...box.option(item.id)} className={css.option}>
            <AreaDot id={item.area} />
            <span className="truncate">
              <Marked text={item.title} ranges={ranges} />
              {also && <span className={css.also}> {also}</span>}
            </span>
          </div>
        ))}
      </div>
      <p role="status" className={open && hits && !shown.length ? css.none : 'sr-only'}>
        {open && hits && (shown.length ? `${hits.length} found` : 'No note has this name.')}
      </p>
    </div>
  );
}
