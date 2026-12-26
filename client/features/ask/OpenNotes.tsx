import { useEffect, useId, useMemo, useState } from 'react';
import type { NotePath, OpenNote } from '../../../shared/types.ts';
import { titleOf } from '../../../shared/paths.ts';
import { areaOfPath } from '../../../shared/areas.ts';
import { api, messageOf } from '../../lib/api.ts';
import { plural } from '../../lib/words.ts';
import { useNotes, useSettings } from '../../store/vault.ts';
import { AreaDot, Button, Check, Problem, Row, Rows, Select, Skeleton } from '../../ui/index.ts';
import css from './ask.module.css';

function OpenRow({ note, chosen, onToggle }: { note: OpenNote; chosen: boolean; onToggle: () => void }) {
  const { areas } = useSettings();
  const id = useId();
  const title = titleOf(note.path);
  return (
    <Row
      lead={
        <span className={css.lead}>
          <Check id={id} label={`Fill in ${title}`} checked={chosen} onChange={onToggle} />
          <AreaDot id={areaOfPath(note.path, areas)} />
        </span>
      }
      title={<label htmlFor={id}>{title}</label>}
      detail={note.first.join(' · ')}
      side={note.playbook ? `Playbook, ${plural(note.open, 'step')}` : `${note.open} open`}
    />
  );
}

/** Notes with questions nobody answered, to choose the ones that Claude should fill in. */
export function OpenNotes({ area, chosen, onArea, onChoose }: { area: string | null; chosen: NotePath[]; onArea: (area: string | null) => void; onChoose: (notes: NotePath[]) => void }) {
  const { areas } = useSettings();
  const notes = useNotes();
  const [open, setOpen] = useState<OpenNote[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Every saved note is a new map, so what was answered goes from the list by itself.
  useEffect(() => {
    let gone = false;
    api.openNotes().then(
      (found) => !gone && setOpen(found),
      (error: unknown) => !gone && setProblem(messageOf(error)),
    );
    return () => void (gone = true);
  }, [notes]);

  const shown = useMemo(() => (open ?? []).filter(({ path }) => !area || areaOfPath(path, areas) === area), [open, area, areas]);
  const all = shown.length > 0 && shown.every(({ path }) => chosen.includes(path));
  const name = areas.find(({ id }) => id === area)?.name;
  if (problem) return <Problem>{problem}</Problem>;
  if (!open) return <Skeleton lines={3} label="Looking for open notes" />;
  return (
    <div className={css.part} role="group" aria-label="Notes to fill in">
      <div className={css.line}>
        <Select label="Notes to fill in" value={area ?? ''} onChange={(event) => onArea(event.target.value || null)}>
          <option value="">All areas ({open.length})</option>
          {areas.map(({ id, name: label }) => {
            const count = open.filter(({ path }) => areaOfPath(path, areas) === id).length;
            return (
              <option key={id} value={id}>
                {label} ({count})
              </option>
            );
          })}
        </Select>
        {shown.length > 0 && (
          <Button onClick={() => onChoose(all ? chosen.filter((path) => !shown.some((note) => note.path === path)) : [...new Set([...chosen, ...shown.map(({ path }) => path)])])}>
            {all ? 'Choose none' : name ? `Choose all of ${name}` : 'Choose all'}
          </Button>
        )}
      </div>
      {shown.length ? (
        <div className={css.open}>
          <Rows label="Open notes">
            {shown.map((note) => (
              <OpenRow key={note.path} note={note} chosen={chosen.includes(note.path)} onToggle={() => onChoose(chosen.includes(note.path) ? chosen.filter((path) => path !== note.path) : [...chosen, note.path])} />
            ))}
          </Rows>
        </div>
      ) : (
        <p className={css.quiet}>{name ? `Nothing is open in ${name}.` : 'Nothing is open. Every question in your notes has an answer.'}</p>
      )}
      <p className={css.quiet}>Each note becomes a draft of its own. Your words stay as they are, and what your notes do not say stays open. A playbook is worked through in a new note.</p>
    </div>
  );
}
