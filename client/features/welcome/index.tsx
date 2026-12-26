import { ArrowLeft } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { AreaId, StarterNote } from '../../../shared/types.ts';
import { areaNameProblem, startAreas } from '../../../shared/areas.ts';
import { loadVault } from '../../app/live.ts';
import { api, messageOf } from '../../lib/api.ts';
import { openNote } from '../../store/tabs.ts';
import { useNotes, useSettings, useVault } from '../../store/vault.ts';
import { switchTo, useWorkspaces } from '../../store/workspaces.ts';
import { Button, Problem, Switch, TextField } from '../../ui/index.ts';
import { AreaChoice } from './AreaChoice.tsx';
import { OwnNotes } from './OwnNotes.tsx';
import { Preview } from './Preview.tsx';
import css from './welcome.module.css';

/** What a workspace is called until somebody gives it a name. */
const UNNAMED = 'My startup';

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Set-up for a new, empty vault. Shown instead of the app until it is finished. */
export default function Welcome({ onDone }: { onDone: () => void }) {
  const { path, kind, workspace } = useVault((state) => state.info);
  const { folders, name: given } = useSettings();
  const usual = startAreas(kind);
  const personal = kind === 'personal';
  /** The way back, when this is not the only workspace. */
  const other = useWorkspaces(({ list }) => list.find((one) => one.id !== workspace && !one.missing));
  const found = useNotes().size;
  const form = useRef<HTMLFormElement>(null);
  const [name, setName] = useState(given === UNNAMED ? '' : given);
  const [choices, setChoices] = useState(() => usual.map((area) => ({ ...area, on: true })));
  const [starter, setStarter] = useState(true);
  const [notes, setNotes] = useState<StarterNote[]>([]);
  const [near, setNear] = useState<AreaId | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Set up your workspace · Atlas';
    // Without the list the screen only misses its numbers.
    api.starterNotes().then(setNotes, () => {});
  }, []);

  const kept = choices.filter((area) => area.on);
  const keptIds = kept.map((area) => area.id).join();
  const coming = useMemo(() => {
    const ids = keptIds.split(',');
    return starter ? notes.filter((note) => note.area === null || ids.includes(note.area)) : [];
  }, [notes, keptIds, starter]);
  const nameProblem = (id: AreaId, wanted: string): string | null =>
    areaNameProblem(wanted, kept.filter((other) => other.id !== id).map((other) => other.name), folders);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const wrong = kept.length ? '[aria-invalid="true"]' : 'input[type="checkbox"]';
    if (!kept.length || kept.some((area) => nameProblem(area.id, area.name))) return form.current?.querySelector<HTMLInputElement>(wrong)?.focus();
    setBusy(true);
    setProblem(null);
    try {
      const { open } = await api.setUp({ name, areas: kept.map((area) => ({ id: area.id, name: area.name })), starter });
      if (open) openNote(open);
      await loadVault();
      onDone();
    } catch (error) {
      setProblem(messageOf(error));
      setBusy(false);
    }
  };

  return (
    <div className={css.screen}>
      <main className={css.choices}>
        <form ref={form} onSubmit={(event) => void submit(event)} noValidate>
          <header>
            <h1>Set up your workspace</h1>
            <p>Plain text files in a folder on this computer. You can change all of this later.</p>
            {other && (
              <Button variant="quiet" size="small" icon={ArrowLeft} className={css.back} onClick={() => void switchTo(other.id, { ask: false })}>
                Back to {other.name}
              </Button>
            )}
          </header>

          <TextField label={personal ? 'Name' : 'Company name'} className={css.company} hint={personal ? 'Only you see it.' : 'No name yet? Leave it empty.'} value={name} maxLength={60} autoFocus autoComplete="off" onChange={(event) => setName(event.target.value)} />

          <fieldset className={css.areas} aria-describedby="areas-note">
            <legend>Areas</legend>
            <p id="areas-note" role={kept.length ? undefined : 'alert'} data-wrong={!kept.length || undefined}>
              {kept.length ? 'Each one becomes a folder. Click a name to change it.' : 'Keep at least one area.'}
            </p>
            <ul onPointerLeave={() => setNear(null)}>
              {choices.map((area, i) => (
                <AreaChoice
                  key={area.id}
                  area={area}
                  on={area.on}
                  fallback={usual[i]!.name}
                  problem={area.on ? nameProblem(area.id, area.name) : null}
                  onNear={() => setNear(area.on ? area.id : null)}
                  onChange={(change) => setChoices((all) => all.map((other) => (other.id === area.id ? { ...other, ...change } : other)))}
                />
              ))}
            </ul>
          </fieldset>

          <Switch label="Add the starter notes" hint={personal ? 'Questions to answer, first tasks and templates.' : 'Questions to answer, first tasks, templates and playbooks.'} checked={starter} onChange={setStarter} />

          {problem && !found && <Problem>{problem}</Problem>}
          {found > 0 && !busy ? (
            <Problem
              action={
                <Button variant="primary" onClick={() => void loadVault().then(onDone)}>
                  Open the workspace
                </Button>
              }
            >
              {`This folder has ${count(found, 'note')} now, so there is nothing to set up.`}
            </Problem>
          ) : (
            <div className={css.finish}>
              <Button type="submit" variant="primary" size="large" busy={busy}>
                Set up my workspace
              </Button>
              <p aria-live="polite">
                {kept.length > 0 && (
                  <>
                    {coming.length > 0 && `${count(coming.length, 'note')} in `}
                    {count(kept.length + Object.keys(folders).length, 'folder')}, saved in <span className={css.path}>{path}</span>
                  </>
                )}
              </p>
            </div>
          )}
        </form>
        <OwnNotes path={path} />
      </main>
      <Preview name={name.trim() || given} path={path} folders={folders} areas={choices} notes={coming} near={near} />
    </div>
  );
}
