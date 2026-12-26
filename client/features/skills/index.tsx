import { Play, Search, Star } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { AreaId, NoteMeta } from '../../../shared/types.ts';
import { fold } from '../../../shared/fuzzy.ts';
import { plainName } from '../../../shared/skills.ts';
import { go, useRoute } from '../../app/router.ts';
import { cx } from '../../lib/cx.ts';
import { plural } from '../../lib/words.ts';
import { loadSkills, useRuns } from '../../store/runs.ts';
import { openRun } from '../../store/ui.ts';
import { isTemplate, useVault } from '../../store/vault.ts';
import { AreaDot, Button, Empty, Problem, Row, Rows, Section, Select, Skeleton } from '../../ui/index.ts';
import { ClaudeProblem } from './ClaudeProblem.tsx';
import { countAreas, findSkill, listSkills, makeSkillFinder, playbookSkill, sourceName, type ListedSkill } from './library.ts';
import { SkillPage } from './SkillPage.tsx';
import css from './skills.module.css';

const ALL = 'all';
const OTHER = 'other';

function SkillRow({ item: { skill, name, line }, chosen, starred }: { item: ListedSkill; chosen: boolean; starred: boolean }) {
  return (
    <Row
      to={{ view: 'skills', id: skill.id }}
      selected={chosen}
      className={css.row}
      lead={<AreaDot id={skill.area} />}
      title={name}
      detail={line}
      side={
        <>
          {starred && <Star size={14} strokeWidth={1.75} aria-label="Starred" className={css.star} />}
          <span className={css.source}>{sourceName(skill)}</span>
        </>
      }
    />
  );
}

/** Every skill on this computer, by area, with the founder's playbooks and favourites on top. */
export default function SkillsView() {
  const { skills, claude, error } = useRuns();
  const { notes, settings } = useVault();
  const id = useRoute(({ route }) => (route.view === 'skills' ? route.id : undefined));
  const [query, setQuery] = useState('');
  const [area, setArea] = useState<AreaId>(ALL);
  const sought = useDeferredValue(query.trim());
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => void loadSkills(), []);

  const all = useMemo(() => listSkills(skills ?? []), [skills]);
  const find = useMemo(() => makeSkillFinder(all), [all]);
  const counts = useMemo(() => countAreas(all, settings.areas), [all, settings.areas]);
  const fits = (of: AreaId | null): boolean => area === ALL || (area === OTHER ? of === null : of === area);

  const found = useMemo(() => (sought ? find(sought) : all), [find, all, sought]).filter(({ skill }) => fits(skill.area));
  const { starred } = settings.skills;
  const top = sought ? [] : found.filter(({ skill }) => starred.includes(skill.id));
  const rest = sought ? found : found.filter(({ skill }) => !starred.includes(skill.id));

  const playbooks = useMemo(() => {
    const words = fold(sought).split(/\s+/).filter(Boolean);
    return [...notes.values()]
      .filter((note) => playbookSkill(note) && !isTemplate(note.path, settings))
      .filter((note) => words.every((word) => fold(`${note.title} ${playbookSkill(note)}`).includes(word)))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [notes, settings, sought]).filter((note) => fits(note.area));

  const chosen = id ? findSkill(skills ?? [], id) : undefined;

  // On small screens the page covers the list, and the row that had the focus is gone.
  useEffect(() => {
    const active = document.activeElement as HTMLElement | null;
    if (heading.current && (active?.contains(heading.current) || !active?.offsetParent)) heading.current.focus();
  }, [chosen?.id]);

  // Opened from an address or another view, the skill can be far down the list.
  const shown = !!chosen;
  useEffect(() => {
    if (shown) list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [shown]);

  const close = (): void => {
    go({ view: 'skills' });
    requestAnimationFrame(() => search.current?.focus());
  };

  /** Arrow keys go through the rows of all groups. */
  const move = (event: KeyboardEvent): void => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (event.key === 'Escape' && (query || id)) {
      event.preventDefault();
      if (query) setQuery('');
      else close();
      search.current?.focus();
      return;
    }
    if (!step || event.target instanceof HTMLSelectElement) return;
    const rows = [...list.current!.querySelectorAll<HTMLElement>('li a')];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    if (at < 0 && document.activeElement !== search.current) return;
    event.preventDefault();
    if (at + step < 0) search.current?.focus();
    else rows[at + step]?.focus();
  };

  const nameOf = (note: NoteMeta): string => {
    const wanted = playbookSkill(note)!;
    const skill = findSkill(skills ?? [], wanted);
    return skill ? `Uses ${plainName(skill.name)}` : skills ? `Needs the skill ${wanted}, which is not on this computer` : '';
  };
  const rows = (items: ListedSkill[], label: string) => (
    <Rows label={label}>
      {items.map((item) => (
        <SkillRow key={item.skill.id} item={item} chosen={item.skill.id === chosen?.id} starred={starred.includes(item.skill.id)} />
      ))}
    </Rows>
  );
  const areaName = counts.find((one) => (one.id ?? OTHER) === area)?.name;

  return (
    <div className={cx(css.view, chosen && css.open)}>
      <div className={css.main} ref={list} onKeyDown={move}>
        <header className={css.head}>
          <h1>Skills</h1>
          <p>Ways of working that Claude has learned. Give one a note, and it writes a draft for you.</p>
          <div className={css.field}>
            <Search size={17} strokeWidth={1.75} aria-hidden />
            <input ref={search} type="search" aria-label="Find a skill" placeholder={skills?.length ? `Find one of ${plural(skills.length, 'skill')}` : 'Find a skill'} value={query} maxLength={200} autoFocus={!id} onChange={(event) => setQuery(event.target.value)} />
          </div>
          <div className={css.narrow}>
            <Select label="Area" hideLabel value={area} onChange={(event) => setArea(event.target.value)}>
              <option value={ALL}>All areas</option>
              {counts.map(({ id: of, name, count }) => (
                <option key={of ?? OTHER} value={of ?? OTHER}>
                  {name} ({count})
                </option>
              ))}
            </Select>
          </div>
        </header>

        <nav className={css.areas} aria-label="Areas">
          {[{ id: ALL, name: 'All', count: all.length }, ...counts].map(({ id: of, name, count }) => (
            <button key={of ?? OTHER} type="button" aria-pressed={area === (of ?? OTHER)} onClick={() => setArea(of ?? OTHER)}>
              {of === ALL ? <span className={css.gap} /> : <AreaDot id={of} />}
              <span>{name}</span>
              <span className={css.count}>{count}</span>
            </button>
          ))}
        </nav>

        <div className={css.list}>
          {claude?.problem && <ClaudeProblem claude={claude} />}
          {error && (
            <Problem
              action={
                <Button size="small" onClick={() => void loadSkills(true)}>
                  Try again
                </Button>
              }
            >
              {error}
            </Problem>
          )}
          {id && skills && !chosen && <Problem>The skill "{id}" is not on this computer any more.</Problem>}
          {!skills && !error && <Skeleton lines={8} label="Looking for your skills" />}
          {top.length > 0 && (
            <Section title="Starred" count={top.length}>
              {rows(top, 'Starred')}
            </Section>
          )}
          {playbooks.length > 0 && (
            <Section title="Your playbooks" count={playbooks.length}>
              <Rows label="Your playbooks">
                {playbooks.map((note) => (
                  <Row
                    key={note.path}
                    note={note.path}
                    className={css.row}
                    lead={<AreaDot id={note.area} />}
                    title={note.title}
                    detail={nameOf(note)}
                    side={
                      <Button size="small" icon={Play} aria-label={`Run ${note.title}`} onClick={() => openRun({ notePath: note.path })}>
                        Run
                      </Button>
                    }
                  />
                ))}
              </Rows>
            </Section>
          )}
          {rest.length > 0 && (
            <Section title={sought ? 'Skills' : area === ALL ? 'All skills' : (areaName ?? 'Skills')} count={rest.length}>
              {rows(rest, 'Skills')}
            </Section>
          )}
          {skills && !found.length && !playbooks.length && (all.length || sought ? (
            <Empty
              title="No skill fits"
              actions={
                <Button
                  onClick={() => {
                    setQuery('');
                    setArea(ALL);
                    search.current?.focus();
                  }}
                >
                  Show all skills
                </Button>
              }
            >
              Try another word, or look in all areas.
            </Empty>
          ) : null)}
          {skills?.length === 0 && !sought && (
            <Empty title="No skills on this computer yet">
              A skill is a folder with a file called SKILL.md. Put it in the folder .claude/skills in your home folder, or install a plugin in Claude Code. It shows up here.
            </Empty>
          )}
        </div>
      </div>
      {chosen && (
        <aside className={css.side} aria-label="Chosen skill">
          <SkillPage key={chosen.id} skill={chosen} heading={heading} onClose={close} />
        </aside>
      )}
    </div>
  );
}
