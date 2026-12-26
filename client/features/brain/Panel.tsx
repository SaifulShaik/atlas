import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Area, NotePath } from '../../../shared/types.ts';
import { plainName, shortDescription } from '../../../shared/skills.ts';
import { nextPayment, soonestFirst } from '../../../shared/subscriptions.ts';
import { go } from '../../app/router.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { useToday } from '../../lib/useToday.ts';
import { SEVERITY } from '../../store/defects.ts';
import { shownDefects, useSubscriptions } from '../../store/records.ts';
import { DEFECTS_VIEW, useKind } from '../../store/workspaces.ts';
import { changeTask } from '../../store/actions.ts';
import { useRuns } from '../../store/runs.ts';
import { openNote } from '../../store/tabs.ts';
import { openRun } from '../../store/ui.ts';
import { isTemplate, useArea, useGraph, useNote, useNotes, useRecentNotes, useSettings, useVault } from '../../store/vault.ts';
import { A, AreaDot, Button, Check, IconButton, Row, Rows, Section, TimeAgo } from '../../ui/index.ts';
import { dueLabel } from '../../lib/time.ts';
import css from './panel.module.css';

/** The quiet column beside the brain. On small screens it is a sheet at the bottom. */
function Panel({ title, label, onClose, children }: { title: string; label: string; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const before = useRef(title);
  useEffect(() => {
    if (before.current === title) return;
    before.current = title;
    panel.current!.scrollTop = 0;
    // The row that was pressed is gone, so the keyboard goes on from the top of the new note.
    if (document.activeElement === document.body || panel.current!.contains(document.activeElement)) heading.current!.focus({ preventScroll: true });
  }, [title]);
  return (
    <aside ref={panel} className={css.panel} aria-label={label}>
      <header>
        <h2 ref={heading} tabIndex={-1}>
          {title}
        </h2>
        <IconButton label="Close" icon={X} keys="escape" onClick={onClose} />
      </header>
      {children}
    </aside>
  );
}

interface PickProps {
  onPick: (path: NotePath) => void;
  onClose: () => void;
}

export function NotePanel({ path, onPick, onClose }: PickProps & { path: NotePath }) {
  const note = useNote(path);
  const notes = useNotes();
  const settings = useSettings();
  const graph = useGraph();
  const area = useArea(note?.area);
  const connected = useMemo(() => {
    const paths = new Set([...(graph.out.get(path) ?? []), ...(graph.back.get(path) ?? []).map((link) => link.from)]);
    paths.delete(path);
    return [...paths].flatMap((other) => (isTemplate(other, settings) ? [] : (notes.get(other) ?? []))).sort((a, b) => graph.degree(b.path) - graph.degree(a.path) || a.title.localeCompare(b.title));
  }, [graph, notes, settings, path]);
  if (!note) return null;
  const tasks = note.tasks.filter((task) => !task.done);
  return (
    <Panel title={note.title} label="Chosen note" onClose={onClose}>
      <p className={css.facts}>
        <AreaDot id={note.area} />
        {area?.name ?? 'Not sorted yet'}
        <span>
          Edited <TimeAgo time={note.modified} />
        </span>
      </p>
      {note.excerpt && <p className={css.excerpt}>{note.excerpt}</p>}
      {note.tags.length > 0 && (
        <p className={css.tags}>
          {note.tags.map((tag) => (
            <A key={tag} to={{ view: 'search', query: `tag:${tag}` }}>
              #{tag}
            </A>
          ))}
        </p>
      )}
      <Button variant="primary" className={css.main} onClick={(event) => openNote(path, { newTab: event.metaKey || event.ctrlKey })}>
        Open the note
      </Button>
      {tasks.length > 0 && (
        <Section title="Open tasks" count={tasks.length} className={css.section}>
          <ul className={css.tasks}>
            {tasks.map((task) => (
              <li key={task.id}>
                <Check label={`Done: ${task.text}`} checked={false} onChange={() => void changeTask(task, { done: true })} />
                <span>
                  {task.text}
                  {task.due && <span className={css.due}> {dueLabel(task.due)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Connected notes" count={connected.length} className={css.section}>
        {connected.length ? (
          <Rows label="Connected notes">
            {connected.map((other) => (
              <Row key={other.path} title={other.title} lead={<AreaDot id={other.area} />} onClick={() => onPick(other.path)} />
            ))}
          </Rows>
        ) : (
          <p className={css.quiet}>None yet. Write [[ in a note to link it to another one.</p>
        )}
      </Section>
    </Panel>
  );
}

/** Long lists open in steps, so a big area does not slow the panel down. */
const STEP = 60;

export function AreaPanel({ area, onPick, onClose }: PickProps & { area: Area }) {
  const notes = useRecentNotes();
  const [shown, setShown] = useState(STEP);
  const inside = useMemo(() => notes.filter((note) => note.area === area.id), [notes, area.id]);
  useEffect(() => setShown(STEP), [area.id]);
  const kind = useKind();
  const defects = useVault((state) => shownDefects(state)).get(area.id) ?? [];
  const now = useToday();
  const all = useSubscriptions();
  const subs = useMemo(() => all.filter((sub) => sub.area === area.id && sub.status !== 'cancelled').sort(soonestFirst(now)), [all, area.id, now]);
  return (
    <Panel title={area.name} label="Chosen area" onClose={onClose}>
      <p className={css.excerpt}>{area.purpose}</p>
      {kind === 'business' && !ON_PHONE && inside.length > 0 && (
        <Button className={css.main} onClick={() => go({ view: 'ask', job: 'week', area: area.id })}>
          Plan marketing from these ideas
        </Button>
      )}
      {defects.length > 0 && (
        <Section title={DEFECTS_VIEW[kind]} count={defects.length} className={css.section}>
          <Rows label={`${DEFECTS_VIEW[kind]} in ${area.name}`}>
            {defects.map(({ path, title, component, severity, status }) => (
              <Row key={path} note={path} lead={<i className={css.diamond} />} title={title} detail={[SEVERITY[severity], status === 'fixing' ? 'being fixed' : null, component].filter(Boolean).join(' · ')} />
            ))}
          </Rows>
        </Section>
      )}
      {subs.length > 0 && (
        <Section title="Subscriptions" count={subs.length} className={css.section}>
          <Rows label={`Subscriptions in ${area.name}`}>
            {subs.map((sub) => {
              const due = nextPayment(sub, now);
              return <Row key={sub.path} title={sub.title} lead={<i className={css.frame} />} side={due && dueLabel(due, now)} onClick={() => onPick(sub.path)} />;
            })}
          </Rows>
        </Section>
      )}
      <Section title="Notes" count={inside.length} className={css.section}>
        {inside.length ? (
          <Rows label={`Notes in ${area.name}`}>
            {inside.slice(0, shown).map((note) => (
              <Row key={note.path} title={note.title} side={<TimeAgo time={note.modified} />} onClick={() => onPick(note.path)} />
            ))}
          </Rows>
        ) : (
          <p className={css.quiet}>No notes yet. Notes in the folder "{area.folder}" show up here.</p>
        )}
        {inside.length > shown && (
          <Button variant="quiet" className={css.more} onClick={() => setShown(shown + 4 * STEP)}>
            Show more
          </Button>
        )}
      </Section>
    </Panel>
  );
}

export function SkillPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const skill = useRuns((state) => state.skills?.find((one) => one.id === id));
  if (!skill) return null;
  return (
    <Panel title={plainName(skill.name)} label="Chosen skill" onClose={onClose}>
      <p className={css.facts}>Skill{skill.plugin && <span>From {skill.plugin}</span>}</p>
      <p className={css.excerpt}>{shortDescription(skill.description)}</p>
      <Button variant="primary" className={css.main} onClick={() => openRun({ skillId: id })}>
        Use this skill
      </Button>
    </Panel>
  );
}
