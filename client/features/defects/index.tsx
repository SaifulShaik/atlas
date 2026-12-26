import { ChevronRight } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { DEFECT_STATUS, groupDefects, isOpen, type Severity } from '../../../shared/defects.ts';
import { unreadable } from '../../../shared/records.ts';
import { useNextFocus } from '../../lib/useNextFocus.ts';
import { useToday } from '../../lib/useToday.ts';
import { setSeverity, setStatus } from '../../store/defects.ts';
import { useDefects } from '../../store/records.ts';
import { tell } from '../../store/tidy.ts';
import { useAreas, useNotes } from '../../store/vault.ts';
import { DEFECTS_VIEW, useKind } from '../../store/workspaces.ts';
import { AreaDot, Button, Empty, Kbd, NoteLink, Page, Problem, Rows, Section } from '../../ui/index.ts';
import { DefectRow } from './DefectRow.tsx';
import css from './defects.module.css';
import { Noticed } from './Noticed.tsx';
import { QuickAdd } from './QuickAdd.tsx';

export default function Defects() {
  const now = useToday();
  const kind = useKind();
  const areas = useAreas();
  const defects = useDefects();
  const [showSolved, setShowSolved] = useState(false);
  const groups = useMemo(() => groupDefects(defects.filter(isOpen)), [defects]);
  const solved = useMemo(() => defects.filter((defect) => !isOpen(defect)).sort((a, b) => (b.solved ?? '').localeCompare(a.solved ?? '')), [defects]);
  const keepFocus = useNextFocus('li', 'a');

  // A defect that got worse moves up, and the keyboard goes with it.
  const moved = useRef<string | null>(null);
  useLayoutEffect(() => {
    const path = moved.current;
    if (!path) return;
    moved.current = null;
    [...(keepFocus.ref.current?.querySelectorAll<HTMLElement>('[data-defect]') ?? [])].find((one) => one.dataset.defect === path)?.closest('li')?.querySelector('a')?.focus();
  }, [defects]);

  /** Arrows move between defects. 1 to 3 say how bad one is, O, F and S how far it is. */
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const row = (event.target as HTMLElement).closest('li');
    const path = row?.querySelector<HTMLElement>('[data-defect]')?.dataset.defect;
    const defect = defects.find((one) => one.path === path);
    if (!row || !defect || event.metaKey || event.ctrlKey || event.altKey) return;
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('li:has([data-defect])')];
    const at = rows.indexOf(row);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[event.key];
    const status = DEFECT_STATUS.find((one) => one[0] === event.key.toLowerCase());
    if (to !== undefined) rows[Math.min(Math.max(to, 0), rows.length - 1)]?.querySelector('a')?.focus();
    else if (/^[123]$/.test(event.key)) {
      moved.current = path!;
      if (Number(event.key) !== defect.severity) void tell(setSeverity(defect, Number(event.key) as Severity));
    } else if (status) {
      if (status !== 'solved') moved.current = path!;
      if (status !== defect.status) void tell(setStatus(defect, status));
    } else return;
    event.preventDefault();
  };

  return (
    <Page title={DEFECTS_VIEW[kind]} intro={kind === 'personal' ? 'What does not work as it should, the worst first.' : 'What is wrong in each area, the worst first.'}>
      <QuickAdd />
      <Unread />
      <div onKeyDown={onKeyDown} {...keepFocus} className={css.groups}>
        {!groups.length && (
          <Empty title={defects.length ? 'Nothing is wrong right now' : 'Nothing written down yet'}>Write down what goes wrong again and again. Its area turns red in the brain until it is solved.</Empty>
        )}
        {groups.map(({ area: id, parts }) => {
          const name = areas.find((area) => area.id === id)?.name ?? 'No area yet';
          return (
            <Section key={id ?? ''} title={name} count={parts.reduce((sum, part) => sum + part.defects.length, 0)}>
              {parts.map(({ component, defects: own }) => (
                <div key={component ?? ''} className={css.part}>
                  {(component || parts.length > 1) && (
                    <h3>
                      <AreaDot id={id} />
                      {component ?? 'Everything else'}
                    </h3>
                  )}
                  <Rows label={component ? `${name}, ${component}` : name}>
                    {own.map((defect) => (
                      <DefectRow key={defect.path} defect={defect} />
                    ))}
                  </Rows>
                </div>
              ))}
            </Section>
          );
        })}
        {groups.length > 0 && (
          <p className={css.keys}>
            <Kbd keys="1" /> <Kbd keys="2" /> <Kbd keys="3" /> how bad, <Kbd keys="o" /> open, <Kbd keys="f" /> fixing, <Kbd keys="s" /> solved
          </p>
        )}
      </div>
      <Noticed now={now} />
      {solved.length > 0 && (
        <Section
          title="Solved"
          count={solved.length}
          action={
            <Button variant="quiet" size="small" icon={ChevronRight} aria-expanded={showSolved} className={css.fold} onClick={() => setShowSolved(!showSolved)}>
              {showSolved ? 'Hide' : 'Show'}
            </Button>
          }
        >
          {showSolved && (
            <Rows label="Solved">
              {solved.map((defect) => (
                <DefectRow key={defect.path} defect={defect} />
              ))}
            </Rows>
          )}
        </Section>
      )}
    </Page>
  );
}

/** Notes among the others that Atlas cannot read. */
function Unread() {
  const notes = useNotes();
  const broken = useMemo(() => unreadable(notes.values(), 'Defects'), [notes]);
  return broken.map(({ path, title }) => (
    <Problem key={path} action={<NoteLink path={path}>Open the note</NoteLink>}>
      "{title}" is missing here. The lines at its top cannot be read.
    </Problem>
  ));
}
