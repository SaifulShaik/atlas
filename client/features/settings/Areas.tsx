import { ArrowDown, ArrowUp, Ellipsis, Network, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { areaNameProblem, makeArea, MAX_AREAS } from '../../../shared/areas.ts';
import type { Area } from '../../../shared/types.ts';
import { go } from '../../app/router.ts';
import { changeAreas } from '../../store/areas.ts';
import { useNotes, useSettings, useVault } from '../../store/vault.ts';
import { Button, Dot, IconButton, Menu, TextField, type MenuEntry } from '../../ui/index.ts';
import { COLORS, LOBES, mixUps, recolor, shift } from './looks.ts';
import { SavedField } from './SavedField.tsx';
import css from './settings.module.css';

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const withArea = (id: string, change: Partial<Area>) => (areas: Area[]): Area[] => areas.map((area) => (area.id === id ? { ...area, ...change } : area));
const FAILED = 'This could not be saved. Try again.';

function nameProblem(name: string, id?: string): string | null {
  const { areas, folders } = useVault.getState().settings;
  return areaNameProblem(name, areas.filter((area) => area.id !== id).map((area) => area.name), folders);
}

function ColorMenu({ area }: { area: Area }) {
  const { areas } = useSettings();
  const entry = (hue: number): MenuEntry => {
    const user = areas.find((other) => other.hue === hue && other.id !== area.id);
    return {
      label: user ? `${COLORS[hue]}, swap with ${user.name}` : COLORS[hue]!,
      leading: <Dot hue={hue} />,
      checked: hue === area.hue,
      run: () => hue !== area.hue && changeAreas((now) => recolor(now, area.id, hue), `Changed the colour of "${area.name}".`),
    };
  };
  const hues = COLORS.map((_, hue) => hue);
  const isUsed = (hue: number): boolean => areas.some((other) => other.hue === hue && other.id !== area.id);
  return (
    <Menu label={`Colour of ${area.name}`} entries={[...hues.filter((hue) => !isUsed(hue)).map(entry), '-', ...hues.filter(isUsed).map(entry)]}>
      <button type="button" className={css.color} aria-label={`Colour of ${area.name}: ${COLORS[area.hue]}`}>
        <Dot hue={area.hue} />
      </button>
    </Menu>
  );
}

function AreaRow({ area, count, first, last, onMove }: { area: Area; count: number; first: boolean; last: boolean; onMove: (by: -1 | 1) => void }) {
  const folders = useVault((state) => state.folders);
  const alone = useSettings().areas.length === 1;
  const inStep = same(area.name, area.folder);
  const taken = folders.some((folder) => same(folder, area.name));
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    onMove(event.key === 'ArrowUp' ? -1 : 1);
  };
  return (
    <li className={css.area} onKeyDown={onKeyDown}>
      <ColorMenu area={area} />
      <SavedField
        label={`Name of the area ${area.name}`}
        hideLabel
        className={css.areaName}
        value={area.name}
        maxLength={40}
        check={(name) => nameProblem(name, area.id)}
        save={async (name) => ((await changeAreas(withArea(area.id, { name }), `Renamed the area to "${name}".`)) ? null : FAILED)}
      />
      <div className={css.areaActions}>
        {/* Not disabled at the ends: the button would lose the focus on the last step. */}
        <IconButton label={`Move ${area.name} up`} icon={ArrowUp} size="small" aria-disabled={first} onClick={() => onMove(-1)} />
        <IconButton label={`Move ${area.name} down`} icon={ArrowDown} size="small" aria-disabled={last} onClick={() => onMove(1)} />
        <Menu
          label={`Options for ${area.name}`}
          align="end"
          entries={[
            { label: 'Open the area', icon: Network, run: () => go({ view: 'company', area: area.id }) },
            {
              label: 'Remove the area',
              icon: Trash2,
              danger: true,
              disabled: alone,
              run: () => changeAreas((areas) => areas.filter(({ id }) => id !== area.id), `Removed the area "${area.name}". Its notes stay in the folder "${area.folder}".`),
            },
          ]}
        >
          <IconButton label={`Options for ${area.name}`} icon={Ellipsis} size="small" />
        </Menu>
      </div>
      <div className={css.purpose}>
        <SavedField
          label={`Purpose of ${area.name}`}
          hideLabel
          grows
          placeholder="What belongs here?"
          value={area.purpose}
          maxLength={240}
          save={async (purpose) => ((await changeAreas(withArea(area.id, { purpose }), `Changed the purpose of "${area.name}".`)) ? null : FAILED)}
        />
      </div>
      <p className={css.meta}>
        <span>{count === 1 ? '1 note' : `${count} notes`}</span>
        <span>folder "{area.folder}"</span>
        <span>{LOBES[area.region]} of the brain</span>
        {!inStep &&
          (taken ? (
            <span>There is another folder called "{area.name}", so this one keeps its name.</span>
          ) : (
            <button
              type="button"
              className={css.offer}
              onClick={() => void changeAreas(withArea(area.id, { folder: area.name }), `Renamed the folder to "${area.name}".`, { from: area.folder, to: area.name })}
            >
              Rename the folder to "{area.name}"
            </button>
          ))}
      </p>
    </li>
  );
}

function AddArea() {
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (name === null) {
    return (
      <Button icon={Plus} onClick={() => setName('')}>
        Add an area
      </Button>
    );
  }
  const add = async (): Promise<void> => {
    const wanted = name.trim();
    const problem = nameProblem(wanted);
    if (problem) {
      setError(problem);
      return;
    }
    // A folder with this name brings its notes. Otherwise it is made with the first note.
    const { folders } = useVault.getState();
    const folder = folders.find((other) => same(other, wanted)) ?? wanted;
    if (await changeAreas((areas) => [...areas, makeArea(wanted, folder, areas)], `Added the area "${wanted}".`)) setName(null);
  };
  return (
    <form
      className={css.add}
      onSubmit={(event) => {
        event.preventDefault();
        void add();
      }}
      onKeyDown={(event) => event.key === 'Escape' && setName(null)}
    >
      <TextField
        label="Name of the new area"
        hint="Its notes live in a folder with the same name."
        error={error}
        value={name}
        maxLength={40}
        autoFocus
        autoComplete="off"
        onChange={(event) => {
          setName(event.target.value);
          setError(null);
        }}
      />
      <div>
        <Button type="submit">Add</Button>
        <Button variant="quiet" onClick={() => setName(null)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function AreaSettings() {
  const { areas } = useSettings();
  const notes = useNotes();
  const [said, setSaid] = useState('');
  const counts = useMemo(() => {
    const result = new Map<string | null, number>();
    for (const { area } of notes.values()) result.set(area, (result.get(area) ?? 0) + 1);
    return result;
  }, [notes]);
  const similar = mixUps(areas);

  const move = async (area: Area, by: -1 | 1): Promise<void> => {
    const to = areas.indexOf(area) + by;
    if (!areas[to]) return;
    if (await changeAreas((now) => shift(now, area.id, by), 'Changed the order of the areas.')) setSaid(`${area.name} is now ${to + 1} of ${areas.length}.`);
  };
  return (
    <>
      <p className={css.hint}>The parts of your company, in the order of the sidebar. The purpose says what belongs in an area, and Atlas uses its words to suggest where a new note goes.</p>
      <ol className={css.areas}>
        {areas.map((area, index) => (
          <AreaRow key={area.id} area={area} count={counts.get(area.id) ?? 0} first={index === 0} last={index === areas.length - 1} onMove={(by) => void move(area, by)} />
        ))}
      </ol>
      <p className="sr-only" role="status">
        {said}
      </p>
      {similar.map(([a, b]) => (
        <p key={a.id + b.id} className={css.hint}>
          "{a.name}" and "{b.name}" touch in the brain, and their colours look the same to some people. Another colour for one of them helps.
        </p>
      ))}
      {areas.length < MAX_AREAS ? <AddArea /> : <p className={css.hint}>A brain has eight lobes, so eight areas are the most. Remove one to add another.</p>}
    </>
  );
}
