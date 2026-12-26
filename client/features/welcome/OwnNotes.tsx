import { Check, ChevronRight, Copy, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { openAddWorkspace, useWorkspaces } from '../../store/workspaces.ts';
import { Button, IconButton } from '../../ui/index.ts';
import css from './welcome.module.css';

const COMMAND = 'npm start -- ~/path/to/your/notes';

/** For people who come with a folder full of notes. */
export function OwnNotes({ path }: { path: string }) {
  const id = useId();
  const listed = useWorkspaces((state) => state.list.length > 0);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(COMMAND);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <section className={css.own}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <ChevronRight size={16} strokeWidth={1.75} aria-hidden />I already have notes
      </button>
      <div id={id} hidden={!open}>
        {listed ? (
          <>
            <p>Open their folder as a workspace of its own:</p>
            <Button icon={Plus} onClick={openAddWorkspace}>
              Add a workspace
            </Button>
          </>
        ) : (
          <>
            <p>Stop Atlas in the terminal with Ctrl C. Then start it with your folder:</p>
            <div className={css.command}>
              <code>{COMMAND}</code>
              <IconButton label={copied ? 'Copied' : 'Copy the command'} icon={copied ? Check : Copy} size="small" onClick={() => void copy()} />
            </div>
          </>
        )}
        <p>An Obsidian vault works as it is. Atlas adds one hidden folder called .atlas and leaves your notes alone until you change them.</p>
        <p>
          You can also set up here first and move notes into <span className={css.path}>{path}</span> later. They show up at once.
        </p>
      </div>
    </section>
  );
}
