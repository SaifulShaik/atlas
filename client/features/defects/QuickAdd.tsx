import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { readDefectLine, type Severity } from '../../../shared/defects.ts';
import { messageOf } from '../../lib/api.ts';
import { addDefect, SEVERITY } from '../../store/defects.ts';
import { tell } from '../../store/tidy.ts';
import { useAreas } from '../../store/vault.ts';
import { Button, Select } from '../../ui/index.ts';
import css from './defects.module.css';

/** One line that becomes a defect. "Sales, Onboarding: the first mail comes late !!!" fills in everything else. */
export function QuickAdd() {
  const areas = useAreas();
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const line = readDefectLine(text, areas);
  const area = line.area ?? areas.find(({ id }) => id === picked) ?? null;
  const severity: Severity = line.severity ?? 2;

  const save = async (): Promise<void> => {
    if (!line.title || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const done = await addDefect({ title: line.title, area: area?.id ?? null, component: line.component, severity });
      setText('');
      void tell(Promise.resolve(done));
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
      field.current?.focus();
    }
  };

  return (
    <form
      className={css.add}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className={css.line}>
        <div className={css.field}>
          <Plus size={16} strokeWidth={1.75} aria-hidden />
          <input ref={field} aria-label="What is wrong" placeholder="What is wrong?" autoComplete="off" value={text} onChange={(event) => setText(event.target.value)} />
        </div>
        <Select label="Area" hideLabel value={area?.id ?? ''} onChange={(event) => setPicked(event.target.value)} disabled={!!line.area}>
          <option value="">No area yet</option>
          {areas.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
        <Button type="submit" busy={busy} disabled={!line.title}>
          Add
        </Button>
      </div>
      <p className={css.understood} aria-live="polite">
        {problem ?? (line.title ? `${SEVERITY[severity]}, in ${area ? [area.name, line.component].filter(Boolean).join(', ') : 'the inbox'}` : `You can write it all in one line: "${areas[0]?.name ?? 'Sales'}, Start: nobody answers !!!"`)}
      </p>
    </form>
  );
}
