import { useMemo, useState } from 'react';
import { makeFinder } from '../../../shared/fuzzy.ts';
import { basename, dirname } from '../../../shared/paths.ts';
import { useSettings, useVault } from '../../store/vault.ts';
import { Dialog, Dot, Marked, useCombobox } from '../../ui/index.ts';
import css from './explorer.module.css';
import { canMoveTo, type TreeNode } from './tree.ts';

interface Place {
  path: string;
  name: string;
  /** Folders around it, for equal names. */
  around: string;
  hue: number | null;
}

/** Picks the folder a note or folder moves to. Does the same as dragging. */
export function MoveDialog({ node, onMove, onClose }: { node: TreeNode; onMove: (folder: string) => void; onClose: () => void }) {
  const { areas } = useSettings();
  const folders = useVault((state) => state.folders);
  const [query, setQuery] = useState('');

  const places = useMemo(() => {
    const own = new Map(areas.map((area) => [area.folder.toLowerCase(), area]));
    const all = new Set([...areas.map((area) => area.folder), ...folders]);
    const hueOf = (path: string): number | null => own.get(path.split('/')[0]!.toLowerCase())?.hue ?? null;
    const list = [...all]
      .filter((path) => canMoveTo(node, path))
      .map((path): Place => ({ path, name: (dirname(path) ? undefined : own.get(path.toLowerCase())?.name) ?? basename(path), around: dirname(path), hue: hueOf(path) }));
    // Areas first, in their usual order, each followed by its folders.
    const order = (place: Place): number => {
      const at = areas.findIndex((area) => area.folder.toLowerCase() === place.path.split('/')[0]!.toLowerCase());
      return at < 0 ? areas.length : at;
    };
    list.sort((a, b) => order(a) - order(b) || a.path.localeCompare(b.path));
    if (canMoveTo(node, '')) list.push({ path: '', name: 'The top folder', around: '', hue: null });
    return list;
  }, [areas, folders, node]);

  const find = useMemo(() => makeFinder(places, ({ name, around }) => ({ name, place: around })), [places]);
  const shown = useMemo(() => (query.trim() ? find(query) : places.map((item) => ({ item, ranges: [] }))), [find, places, query]);
  const box = useCombobox({ keys: shown.map(({ item }) => item.path), query, onPick: onMove });
  const title = `Move "${node.name}" to`;

  return (
    <Dialog label={title} onClose={onClose} high>
      <div className={css.picker}>
        <h2>{title}</h2>
        <input className={css.input} aria-label="Find a folder" placeholder="Find a folder" value={query} autoFocus onChange={(event) => setQuery(event.target.value)} {...box.input} />
        <div role="listbox" id={box.listId} aria-label="Folders" className={css.places}>
          {shown.map(({ item, ranges }) => (
            <div key={item.path} {...box.option(item.path)} className={css.place}>
              <Dot hue={item.hue} />
              <span className="truncate">
                <Marked text={item.name} ranges={ranges} />
              </span>
              {item.around && <span className={css.around}>{item.around}</span>}
            </div>
          ))}
        </div>
        {!shown.length && <p className={css.none}>No folder is called "{query.trim()}".</p>}
      </div>
    </Dialog>
  );
}
