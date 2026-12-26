import { CornerDownLeft } from 'lucide-react';
import { useRef, useState } from 'react';
import { inboxFacts, thoughtTitle } from '../../../shared/company.ts';
import type { NoteMeta } from '../../../shared/types.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { timeAgo } from '../../lib/time.ts';
import { plural } from '../../lib/words.ts';
import { createNote, trashNote } from '../../store/actions.ts';
import { toast } from '../../store/ui.ts';
import { useSettings } from '../../store/vault.ts';
import { A, IconButton, NoteLink, TextField } from '../../ui/index.ts';
import css from './company.module.css';

/** The way in: a field for a new thought, and what still waits to be sorted. */
export function ComesIn({ notes, onArrive }: { notes: NoteMeta[]; onArrive: () => void }) {
  const settings = useSettings();
  const { count, oldest, latest } = inboxFacts(notes, settings);
  const [text, setText] = useState('');
  const saving = useRef(false);

  const save = async (): Promise<void> => {
    const thought = text.trim();
    if (!thought || saving.current) return;
    saving.current = true;
    const note = await createNote(settings.folders.inbox, thoughtTitle(thought), `${thought}\n`, { open: false });
    saving.current = false;
    // When it could not be saved, the text stays in the field.
    if (!note) return;
    setText((now) => (now.trim() === thought ? '' : now));
    onArrive();
    toast('Saved to the inbox.', { action: ON_PHONE ? undefined : { label: 'Undo', run: () => trashNote(note.path) } });
  };

  return (
    <section className={css.comesIn} aria-labelledby="comes-in">
      <div className={css.waiting}>
        <h2 id="comes-in">Comes in</h2>
        <p>{count ? `${plural(count, 'note')} to sort, the oldest from ${timeAgo(oldest!)}` : 'Nothing to sort'}</p>
      </div>
      <form
        className={css.thought}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <TextField label="A new thought" hideLabel placeholder="What is on your mind? Enter saves it" autoComplete="off" value={text} onChange={(event) => setText(event.target.value)} />
        {text.trim() && <IconButton label="Save to the inbox" icon={CornerDownLeft} size="small" type="submit" />}
      </form>
      {count > 0 && (
        <div className={css.arrived}>
          <ul aria-label="Latest in the inbox">
            {latest.slice(0, 2).map((note) => (
              <li key={note.path}>
                <NoteLink path={note.path} className="truncate" />
              </li>
            ))}
          </ul>
          {!ON_PHONE && (
            <A to={{ view: 'tidy' }} className={css.go}>
              Tidy up
            </A>
          )}
        </div>
      )}
    </section>
  );
}
