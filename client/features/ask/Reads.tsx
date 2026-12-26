import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { titleOf } from '../../../shared/paths.ts';
import { plural } from '../../lib/words.ts';
import { useNotes, useSettings } from '../../store/vault.ts';
import { AreaDot, Button, IconButton, Rows, Row, Select } from '../../ui/index.ts';
import { NotePicker } from '../tidy/NotePicker.tsx';
import css from './ask.module.css';
import type { AskForm } from './form.ts';

/** Chooses what Claude gets to read: everything, one area, or single notes. */
export function Reads({ form, onChange }: { form: AskForm; onChange: (part: Partial<AskForm>) => void }) {
  const { areas } = useSettings();
  const all = useNotes();
  const [picking, setPicking] = useState(false);
  const { reads, area, notes } = form;
  const choose = (value: string): void => {
    if (value === 'notes') onChange({ reads: 'notes' });
    else onChange(value ? { reads: 'area', area: value.slice(1) } : { reads: 'all' });
  };
  return (
    <div className={css.part} role="group" aria-label="What Claude reads">
      <Select label="What Claude reads" value={reads === 'notes' ? 'notes' : reads === 'area' ? `:${area}` : ''} onChange={(event) => choose(event.target.value)}>
        <option value="">All notes of this workspace</option>
        {areas.map(({ id, name }) => (
          <option key={id} value={`:${id}`}>
            Only {name}
          </option>
        ))}
        <option value="notes">Notes I choose</option>
      </Select>
      {reads === 'notes' && (
        <>
          {notes.length > 0 && (
            <Rows label="Chosen notes">
              {notes.map((path) => (
                <Row
                  key={path}
                  note={path}
                  lead={<AreaDot id={all.get(path)?.area ?? null} />}
                  title={titleOf(path)}
                  side={<IconButton label={`Leave out ${titleOf(path)}`} icon={X} onClick={() => onChange({ notes: notes.filter((one) => one !== path) })} />}
                />
              ))}
            </Rows>
          )}
          <Button icon={Plus} onClick={() => setPicking(true)}>
            {notes.length ? 'Add a note' : 'Choose a note'}
          </Button>
          {picking && (
            <NotePicker
              title="Choose a note"
              hint={notes.length ? `${plural(notes.length, 'note')} chosen so far.` : undefined}
              onPick={(path) => {
                onChange({ notes: [...new Set([...notes, path])] });
                setPicking(false);
              }}
              onClose={() => setPicking(false)}
            />
          )}
        </>
      )}
    </div>
  );
}
