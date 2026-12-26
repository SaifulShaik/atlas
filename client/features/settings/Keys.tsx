import { useMemo, useState } from 'react';
import { makeFinder } from '../../../shared/fuzzy.ts';
import { useCommands } from '../../app/commands.ts';
import { Kbd, TextField } from '../../ui/index.ts';
import css from './settings.module.css';

interface Shortcut {
  group: string;
  title: string;
  keys: string[];
}

/** Keys that belong to one place and are no commands. */
const LOCAL: Shortcut[] = [
  { group: 'In the sidebar', title: 'Rename', keys: ['F2'] },
  { group: 'In the sidebar', title: 'Open the menu of a note or folder', keys: ['shift+F10'] },
  { group: 'In the sidebar', title: 'Move to the trash', keys: ['mod+backspace', 'Delete'] },
  { group: 'In lists of notes', title: 'Open in a new tab', keys: ['mod+enter'] },
  { group: 'In the settings', title: 'Move an area up or down', keys: ['alt+arrowup', 'alt+arrowdown'] },
];

export function KeySettings() {
  const commands = useCommands();
  const [query, setQuery] = useState('');
  const all = useMemo(
    () => [
      ...commands.flatMap(({ group, title, keys, alsoKeys = [] }): Shortcut[] => (keys ? [{ group, title, keys: [keys, ...alsoKeys] }] : [])),
      ...LOCAL,
    ],
    [commands],
  );
  const find = useMemo(() => makeFinder(all, ({ title, group }) => ({ name: title, place: group })), [all]);
  const shown = query.trim() ? find(query).map(({ item }) => item) : all;
  const groups = Map.groupBy(shown, ({ group }) => group);
  return (
    <>
      <TextField label="Find a shortcut" hideLabel placeholder="Find a shortcut" type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
      {[...groups].map(([group, shortcuts]) => (
        <div key={group} className={css.item}>
          <h3>{group}</h3>
          <dl className={css.keys}>
            {shortcuts.map(({ title, keys }) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd>
                  {keys.map((key) => (
                    <Kbd key={key} keys={key} />
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      {!shown.length && <p>No shortcut matches "{query.trim()}".</p>}
    </>
  );
}
