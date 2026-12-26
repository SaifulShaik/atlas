import { useEffect, useState } from 'react';
import type { Run, SourceId, SourceInfo } from '../../../shared/types.ts';
import { go } from '../../app/router.ts';
import { api, messageOf, type Sources } from '../../lib/api.ts';
import { plural } from '../../lib/words.ts';
import { attempt } from '../../store/actions.ts';
import { putRun, useRuns } from '../../store/runs.ts';
import { useVault } from '../../store/vault.ts';
import { A, Button, Problem, Select, Skeleton, Switch } from '../../ui/index.ts';
import { SavedField } from './SavedField.tsx';
import css from './settings.module.css';

const NAMES: Record<SourceId, string> = { notion: 'Notion', drive: 'Google Drive' };
const AMOUNTS = [10, 20, 50];

interface SourceProps {
  id: SourceId;
  info: SourceInfo;
  /** The run that reads this source right now. */
  running: Run | undefined;
  onChange: (sources: Sources) => void;
}

function Source({ id, info: { on, read, folder }, running, onChange }: SourceProps) {
  const name = NAMES[id];
  const [most, setMost] = useState(20);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** Where the switch goes while that is being saved. */
  const [turning, setTurning] = useState<boolean | null>(null);
  const missing = id === 'drive' && !folder;

  const change = async (action: () => Promise<Sources>): Promise<string | null> => {
    try {
      onChange(await action());
      setProblem(null);
      return null;
    } catch (error) {
      return messageOf(error);
    }
  };
  const turn = async (yes: boolean): Promise<void> => {
    setTurning(yes);
    setProblem(await change(() => api.setSource(id, { on: yes })));
    setTurning(null);
  };
  const learn = async (): Promise<void> => {
    setBusy(true);
    try {
      const run = await api.learn(id, most);
      putRun(run);
      go({ view: 'review', id: run.id });
    } catch (error) {
      setProblem(messageOf(error));
      setBusy(false);
    }
  };
  return (
    <div className={css.item}>
      <h3>{name}</h3>
      {id === 'drive' && (
        <SavedField
          label="Folder"
          hint="Open the folder in Google Drive and copy the address from the browser. Atlas reads only this folder and what is inside it."
          placeholder="https://drive.google.com/drive/folders/…"
          value={folder ?? ''}
          maxLength={300}
          save={(text) => change(() => api.setSource(id, { folder: text }))}
        />
      )}
      <Switch
        label={`Let Atlas read ${name}`}
        hint={missing ? 'Give the address of the folder first.' : id === 'notion' ? 'Every page that Claude can open there. Tables are left out, only pages are read.' : 'Texts, documents, tables, slides and PDFs. Pictures and films are left out.'}
        checked={turning ?? on}
        disabled={missing}
        onChange={(yes) => void turn(yes)}
      />
      {problem && <Problem>{problem}</Problem>}
      {on && (
        <div className={css.learn}>
          <Select label={`Pages from ${name} in one go`} value={most} onChange={(event) => setMost(Number(event.target.value))}>
            {AMOUNTS.map((amount) => (
              <option key={amount} value={amount}>
                Up to {amount} pages
              </option>
            ))}
          </Select>
          {running ? (
            <A to={{ view: 'review', id: running.id }}>Atlas is reading {name} now</A>
          ) : (
            <Button variant="primary" busy={busy} onClick={() => void learn()}>
              Learn from {name}
            </Button>
          )}
        </div>
      )}
      {read > 0 && (
        <p className={css.line}>
          {plural(read, 'page')} read so far. The next time only new and changed ones are read.
          <Button size="small" disabled={!!running} aria-label={`Forget what was read in ${name}`} onClick={() => void attempt(() => api.forgetSource(id)).then((sources) => sources && onChange(sources))}>
            Start from the beginning
          </Button>
        </p>
      )}
    </div>
  );
}

/** Pages outside of Atlas that it may learn from. Each workspace has its own switches. */
export default function SourceSettings() {
  const { name } = useVault(({ info }) => info);
  const runs = useRuns((state) => state.runs);
  const [sources, setSources] = useState<Sources | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void api.sources().then(setSources, (reason: unknown) => setError(messageOf(reason))), []);

  if (error) return <Problem>{error}</Problem>;
  if (!sources) return <Skeleton lines={4} label="Looking up the sources" />;
  return (
    <>
      <p className={css.hint}>
        Claude reads your pages and writes a short summary of each. The summaries wait for your yes and then live in the folder Sources, where Ask Atlas can use them. This is only for {name}. Your other workspaces do not see it.
      </p>
      {(['notion', 'drive'] as const).map((id) => (
        <Source key={id} id={id} info={sources[id]} running={runs.find(({ status, learn }) => learn?.source === id && (status === 'queued' || status === 'running'))} onChange={setSources} />
      ))}
      <ul className={css.facts}>
        <li>Atlas uses the connection you have in Claude. If there is none yet, add it on claude.ai under Settings, Connectors.</li>
        <li>It reads and never writes there. Every step is checked by Atlas before it happens.</li>
        <li>The text of the pages goes to Claude and counts towards your Claude plan. The small Claude does this work.</li>
        <li>While Claude reads your pages it cannot see your notes, and the other way round.</li>
      </ul>
    </>
  );
}
