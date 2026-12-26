import { CalendarDays, MoreHorizontal } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { basename, dirname, isNote, titleOf } from '../../../shared/paths.ts';
import { LOOSE_KINDS, looseName, type LooseEnd, type LooseKind } from '../../../shared/tidy.ts';
import type { NoteMeta, NotePath } from '../../../shared/types.ts';
import { dueLabel } from '../../lib/time.ts';
import { useNextFocus } from '../../lib/useNextFocus.ts';
import { useToday } from '../../lib/useToday.ts';
import { plural } from '../../lib/words.ts';
import { changeTask } from '../../store/actions.ts';
import { createMissing, fileFolder, fileNote, fixLink, leaveEnds, linkNotes, mergeNote, placeName, tell, tidyIndexOf, trashQuietly, useLooseEnds, type Done } from '../../store/tidy.ts';
import { openNote } from '../../store/tabs.ts';
import { toast } from '../../store/ui.ts';
import { useNotes, useSettings, useVault } from '../../store/vault.ts';
import { A, AreaDot, Button, DayMenu, Empty, IconButton, Menu, Row, Rows, Section, Skeleton, type MenuEntry } from '../../ui/index.ts';
import { NotePicker } from './NotePicker.tsx';
import css from './loose.module.css';

const TEXTS: Record<LooseKind, { title: string; about: string }> = {
  late: { title: 'Waiting for more than a week', about: 'Pick a day that suits you now, or let it go.' },
  link: { title: 'Links that lead nowhere', about: 'The note was renamed, or never written.' },
  same: { title: 'Nearly the same name', about: 'Two notes that may be one.' },
  place: { title: 'Outside your areas', about: 'These have no area, so they are missing where you see all areas around the brain.' },
  alone: { title: 'Not linked to anything', about: 'One link is enough to find a note again from another one. A quiet note in a corner is fine too.' },
  blank: { title: 'Empty notes', about: 'They have a name and nothing else.' },
  props: { title: 'Properties that cannot be read', about: 'Something at the top of the note is written in a way Atlas does not understand.' },
};
const FEW = 8;

/** Leaves a loose end as it is. It does not come back, unless someone asks for it. */
const leave = (end: LooseEnd): Promise<Done | null> =>
  tell(leaveEnds({ add: [end.key] }).then(() => ({ message: `"${looseName(end)}" stays as it is.`, undo: () => leaveEnds({ remove: [end.key] }) })));

async function setDay(end: Extract<LooseEnd, { kind: 'late' }>, due: string | null): Promise<void> {
  const { task } = end;
  if (await changeTask(task, { due })) {
    toast(due ? `"${task.text}" is now due ${dueLabel(due)}.` : `"${task.text}" has no date now.`, { action: { label: 'Undo', run: () => changeTask(task, { due: task.due }) } });
  }
}

/** Things that could be tidier, most useful first. Nothing here has to be done. */
export function Loose() {
  const found = useLooseEnds(useToday());
  const keepFocus = useNextFocus('li', 'button');
  if (!found) return <Skeleton lines={5} />;
  const { ends, left } = found;
  const back = left.length > 0 && (
    <p className={css.left}>
      You left {plural(left.length, 'loose end')} as {left.length === 1 ? 'it is' : 'they are'}.{' '}
      <button type="button" onClick={() => void leaveEnds({ remove: left }).catch(() => toast('That did not work. Try again.', { kind: 'error' }))}>
        Show {left.length === 1 ? 'it' : 'them'} again
      </button>
    </p>
  );
  if (!ends.length) {
    return (
      <>
        <Empty title="No loose ends" actions={<A to={{ view: 'today' }}>See what matters today</A>}>
          Every note has a place, every link leads somewhere, and nothing has waited for long.
        </Empty>
        {back}
      </>
    );
  }
  return (
    <div {...keepFocus}>
      {LOOSE_KINDS.map((kind) => {
        const own = ends.filter((end) => end.kind === kind);
        return own.length > 0 && <Group key={kind} kind={kind} ends={own} />;
      })}
      {back}
    </div>
  );
}

function Group({ kind, ends }: { kind: LooseKind; ends: LooseEnd[] }) {
  const [all, setAll] = useState(false);
  const { title, about } = TEXTS[kind];
  return (
    <Section title={title} count={ends.length}>
      <p className={css.about}>{about}</p>
      <Rows label={title}>
        {(all ? ends : ends.slice(0, FEW)).map((end) => (
          <End key={end.key} end={end} />
        ))}
      </Rows>
      {ends.length > FEW && !all && (
        <Button variant="quiet" size="small" className={css.all} onClick={() => setAll(true)}>
          Show all {ends.length}
        </Button>
      )}
    </Section>
  );
}

const open = (path: NotePath): MenuEntry => ({ label: 'Open the note', run: () => openNote(path) });
const trash = (path: NotePath): MenuEntry => ({ label: 'Move to the trash', run: () => void tell(trashQuietly(path)) });

function End({ end }: { end: LooseEnd }) {
  switch (end.kind) {
    case 'late':
      return <Late end={end} />;
    case 'link':
      return <BrokenLink end={end} />;
    case 'same':
      return <Same end={end} />;
    case 'place':
      return <Homeless end={end} />;
    case 'alone':
      return <Alone end={end} />;
    case 'blank':
      return (
        <Line end={end} path={end.path} detail={placeName(dirname(end.path))} more={[open(end.path)]}>
          <Button size="small" onClick={() => void tell(trashQuietly(end.path))}>
            Move to the trash
          </Button>
        </Line>
      );
    case 'props':
      return (
        <Line end={end} path={end.path} detail={end.problem} more={[trash(end.path)]}>
          <Button size="small" onClick={() => openNote(end.path)}>
            Open the note
          </Button>
        </Line>
      );
  }
}

interface LineProps {
  end: LooseEnd;
  title?: ReactNode;
  detail: ReactNode;
  /** The note the row leads to. */
  path?: NotePath;
  line?: number;
  /** The best fix, one click away. */
  children: ReactNode;
  /** Other ways out. */
  more?: MenuEntry[];
}

function Line({ end, title = looseName(end), detail, path, line, children, more = [] }: LineProps) {
  const area = useVault((state) => (path ? state.notes.get(path)?.area : null) ?? null);
  return (
    <Row
      className={css.row}
      lead={<AreaDot id={area} />}
      title={title}
      detail={detail}
      note={path}
      line={line}
      side={
        <>
          <span className={css.fixes}>{children}</span>
          {more.length > 0 && (
            <Menu label="More ways" entries={more} align="end">
              <IconButton label={`More for ${looseName(end)}`} icon={MoreHorizontal} size="small" />
            </Menu>
          )}
          <Button variant="quiet" size="small" aria-label={`Leave ${looseName(end)} as it is`} onClick={() => void leave(end)}>
            Leave it
          </Button>
        </>
      }
    />
  );
}

function Late({ end }: { end: Extract<LooseEnd, { kind: 'late' }> }) {
  const { task } = end;
  const finish = async (): Promise<void> => {
    if (await changeTask(task, { done: true })) toast(`Done: "${task.text}".`, { action: { label: 'Undo', run: () => changeTask(task, { done: false }) } });
  };
  return (
    <Line end={end} path={task.path} line={task.line} detail={`${titleOf(task.path)}, ${dueLabel(task.due!)}`} more={[{ label: 'It is done', run: finish }, { label: 'Remove the date', run: () => setDay(end, null) }]}>
      <DayMenu label="New day" due={task.due} align="end" onPick={(day) => void setDay(end, day)}>
        <Button size="small" icon={CalendarDays}>
          Pick a new day
        </Button>
      </DayMenu>
    </Line>
  );
}

function BrokenLink({ end }: { end: Extract<LooseEnd, { kind: 'link' }> }) {
  const [choosing, setChoosing] = useState(false);
  const { target, from, fix } = end;
  const places = [...new Set(from.map((link) => titleOf(link.from)))];
  const more: MenuEntry[] = [
    { label: 'Choose another note…', run: () => setChoosing(true) },
    fix !== null && { label: `Create "${titleOf(target)}"`, run: () => void tell(createMissing(end)) },
  ];
  return (
    <>
      <Line end={end} path={from[0]!.from} line={from[0]!.line} title={<span className={css.broken}>{target}</span>} detail={`In ${places.slice(0, 2).join(' and ')}${places.length > 2 ? ` and ${places.length - 2} more` : ''}`} more={more}>
        {fix ? (
          <Button size="small" onClick={() => void tell(fixLink(end, fix))}>
            <span className={css.fix}>Link to {titleOf(fix)}</span>
          </Button>
        ) : (
          <Button size="small" onClick={() => void tell(createMissing(end))}>
            Create the note
          </Button>
        )}
      </Line>
      {choosing && (
        <NotePicker
          title={`Where should "${target}" lead?`}
          suggested={fix ? [fix] : []}
          onClose={() => setChoosing(false)}
          onPick={(path) => {
            setChoosing(false);
            void tell(fixLink(end, path));
          }}
        />
      )}
    </>
  );
}

function Same({ end }: { end: Extract<LooseEnd, { kind: 'same' }> }) {
  const notes = useNotes();
  const [a, b] = end.notes;
  const other = notes.get(b);
  const keep = (into: NotePath, path: NotePath): MenuEntry => ({ label: `Keep "${titleOf(into)}"${titleOf(into) === titleOf(path) ? ` in ${placeName(dirname(into))}` : ''}`, run: () => void tell(mergeNote(path, into)) });
  return (
    <Line
      end={end}
      path={a}
      title={titleOf(a)}
      detail={`and "${titleOf(b)}" in ${placeName(dirname(b))}, ${plural(other?.words ?? 0, 'word')}`}
      more={[a, b].map((path) => ({ label: `Open "${titleOf(path)}"`, run: () => openNote(path) }))}
    >
      <Menu label="Which name stays?" align="end" entries={[{ heading: 'Both texts end up in one note' }, keep(a, b), keep(b, a)]}>
        <Button size="small">Merge…</Button>
      </Menu>
    </Line>
  );
}

function Homeless({ end }: { end: Extract<LooseEnd, { kind: 'place' }> }) {
  const settings = useSettings();
  const note = useNotes().get(end.path);
  const idea = useMemo(() => note && tidyIndexOf(useVault.getState()).places({ title: note.title, text: note.excerpt, tags: note.tags, path: note.path })[0], [note]);
  const put = (folder: string): void => void tell(isNote(end.path) ? fileNote(end.path, folder) : fileFolder(end.path, folder));
  const areas = settings.areas.map((area) => ({ label: area.name, leading: <AreaDot id={area.id} />, run: () => put(area.folder) }));
  return (
    <Line end={end} path={note?.path} title={note ? note.title : basename(end.path)} detail={note ? 'At the top level' : `A folder with ${plural(end.count, 'note')}`} more={idea ? areas : note && [open(end.path)]}>
      {idea ? (
        <Button size="small" onClick={() => put(idea.folder)}>
          Move to {placeName(idea.folder)}
        </Button>
      ) : (
        <Menu label="Move to" entries={areas} align="end">
          <Button size="small">Move to…</Button>
        </Menu>
      )}
    </Line>
  );
}

function Alone({ end }: { end: Extract<LooseEnd, { kind: 'alone' }> }) {
  const note = useNotes().get(end.path);
  const [choosing, setChoosing] = useState(false);
  if (!note) return null;
  const near = (one: NoteMeta): NotePath[] => {
    const index = tidyIndexOf(useVault.getState());
    const question = { title: one.title, text: one.excerpt, tags: one.tags, path: one.path };
    return [...new Set([...index.mentioned(one.excerpt, one.path), ...index.similar(question).map(({ path }) => path)])];
  };
  return (
    <>
      <Line end={end} path={end.path} detail={note.excerpt || placeName(note.folder)} more={[open(end.path), trash(end.path)]}>
        <Button size="small" onClick={() => setChoosing(true)}>
          Link it…
        </Button>
      </Line>
      {choosing && (
        <NotePicker
          title={`Link "${note.title}" to`}
          hint="A line with the link goes to the end of the note."
          suggested={near(note)}
          except={note.path}
          onClose={() => setChoosing(false)}
          onPick={(path) => {
            setChoosing(false);
            void tell(linkNotes(note.path, path));
          }}
        />
      )}
    </>
  );
}
