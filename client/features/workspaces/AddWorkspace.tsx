import { useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { safeTitle } from '../../../shared/paths.ts';
import type { WorkspaceKind } from '../../../shared/types.ts';
import { api, messageOf } from '../../lib/api.ts';
import { useVault } from '../../store/vault.ts';
import { switchTo, useWorkspaces } from '../../store/workspaces.ts';
import { Button, Dialog, Problem, Segments, TextField } from '../../ui/index.ts';
import css from './workspaces.module.css';

const KINDS: { value: WorkspaceKind; label: string }[] = [
  { value: 'personal', label: 'Personal' },
  { value: 'business', label: 'Business' },
];

const HINTS: Record<WorkspaceKind, string> = {
  personal: 'Starts with areas such as Health, Money, Home and Travel.',
  business: 'Starts with areas such as Product, Sales and Operations.',
};

const suggest = (name: string): string => `~/Atlas ${safeTitle(name.trim() || 'Personal')}`;

export default function AddWorkspace() {
  const list = useWorkspaces((state) => state.list);
  const [kind, setKind] = useState<WorkspaceKind>(() => (list.some((one) => one.kind === 'personal') ? 'business' : 'personal'));
  const [name, setName] = useState(kind === 'personal' ? 'Personal' : '');
  /** Null as long as the folder follows the name. */
  const [folder, setFolder] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const close = (): void => useWorkspaces.setState({ adding: false });
  const place = folder ?? (name.trim() ? suggest(name) : '');

  const add = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    if (!name.trim()) {
      setProblem('Give the workspace a name.');
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const { id } = await api.addWorkspace({ name, kind, folder: place });
      // The words in this window are saved now, so nothing is left to ask about.
      flushSync(close);
      void switchTo(id, { ask: !useVault.getState().info.firstRun });
    } catch (error) {
      setProblem(messageOf(error));
      setBusy(false);
    }
  };

  return (
    <Dialog label="Add a workspace" onClose={close}>
      <form className={css.add} onSubmit={(event) => void add(event)}>
        <div className={css.intro}>
          <h2>Add a workspace</h2>
          <p>A workspace has a folder, settings and skills of its own. Only one is open at a time, and nothing in it can see the others.</p>
        </div>
        <div className={css.kind}>
          <Segments label="What it is for" value={kind} options={KINDS} onChange={setKind} />
          <p>{HINTS[kind]}</p>
        </div>
        <TextField label="Name" value={name} maxLength={60} autoFocus autoComplete="off" onFocus={(event) => event.target.select()} onChange={(event) => setName(event.target.value)} />
        <TextField
          label="Folder"
          value={place}
          hint="A new folder, or one that already holds notes. Nothing in it is changed."
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setFolder(event.target.value)}
        />
        {problem && <Problem>{problem}</Problem>}
        <div className={css.actions}>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" type="submit" busy={busy}>
            Add and open
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
