import { FilePlus2, Play } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AreaFacts } from '../../../shared/company.ts';
import type { Run } from '../../../shared/types.ts';
import { cx } from '../../lib/cx.ts';
import { plural } from '../../lib/words.ts';
import { createNote } from '../../store/actions.ts';
import { loadSkillList, useRuns } from '../../store/runs.ts';
import { openNote } from '../../store/tabs.ts';
import { openRun } from '../../store/ui.ts';
import { useSettings } from '../../store/vault.ts';
import { A, Button, NoteLink, TimeAgo } from '../../ui/index.ts';
import { runTitle } from '../review/draft.ts';
import { listSkills, playbookSkill } from '../skills/library.ts';
import css from './company.module.css';
import { TaskLine } from './TaskLine.tsx';

const FEW = 4;

function Part({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) {
  return (
    <section className={css.part} aria-label={title}>
      <h4>
        {title}
        {side && <span className={css.count}>{side}</span>}
      </h4>
      {children}
    </section>
  );
}

const firstPlan = (purpose: string): string => `${purpose ? `${purpose}\n\n` : ''}## Set up\n\n- [ ] Write down what this area should reach this quarter\n`;

/** Everything about the chosen area, in the order a founder needs it: what to do, what there is, what can help. */
export function Details({ facts, drafts, today }: { facts: AreaFacts; drafts: Run[]; today: string }) {
  const { area, home, notes, steps, tasks, hubs } = facts;
  const { starred } = useSettings().skills;
  const skills = useRuns((state) => state.skills);
  const [allTasks, setAllTasks] = useState(false);
  useEffect(() => void loadSkillList().catch(() => {}), []);

  const ownSkills = useMemo(() => {
    const own = listSkills((skills ?? []).filter((skill) => skill.area === area.id));
    return [...own.filter(({ skill }) => starred.includes(skill.id)), ...own.filter(({ skill }) => !starred.includes(skill.id))];
  }, [skills, starred, area.id]);
  const others = notes.filter((note) => note !== home);
  const playbooks = others.filter(playbookSkill).sort((a, b) => a.title.localeCompare(b.title));

  return (
    <div className={css.details}>
      {area.purpose && <p className={css.state}>{area.purpose}</p>}
      <div className={css.actions}>
        {home ? (
          <Button variant="primary" onClick={(event) => openNote(home.path, { newTab: event.metaKey || event.ctrlKey })}>
            Open {area.name}
          </Button>
        ) : (
          <Button variant="primary" onClick={() => void createNote(area.folder, area.name, firstPlan(area.purpose))}>
            Plan {area.name}
          </Button>
        )}
        <Button icon={FilePlus2} onClick={() => void createNote(area.folder)}>
          New note here
        </Button>
      </div>

      {steps.length > 0 && (
        <Part title="Set up" side={`${steps.filter((step) => step.done).length} of ${steps.length}`}>
          <ul>
            {steps.map((step) => (
              <TaskLine key={step.id} task={step} today={today} stays />
            ))}
          </ul>
        </Part>
      )}
      {!home && <p className={css.quiet}>A note with the name of the area keeps its plan. Its open steps show up here.</p>}

      {drafts.length > 0 && (
        <Part title="Waits for your yes">
          <ul>
            {drafts.map((run) => (
              <li key={run.id} className={css.line}>
                <A to={{ view: 'review', id: run.id }} className="truncate">
                  {runTitle(run)}
                </A>
              </li>
            ))}
          </ul>
        </Part>
      )}

      {tasks.length > 0 && (
        <Part title="Open tasks" side={tasks.length}>
          <ul>
            {(allTasks ? tasks : tasks.slice(0, FEW)).map((task) => (
              <TaskLine key={task.id} task={task} today={today} />
            ))}
          </ul>
          {!allTasks && tasks.length > FEW && (
            <button type="button" className={css.go} onClick={() => setAllTasks(true)}>
              Show {tasks.length - FEW} more
            </button>
          )}
        </Part>
      )}

      {others.length > 0 && (
        <Part title="Changed last">
          <ul>
            {others.slice(0, FEW).map((note) => (
              <li key={note.path} className={css.line}>
                <NoteLink path={note.path} className="truncate" />
                <TimeAgo time={note.modified} />
              </li>
            ))}
          </ul>
        </Part>
      )}
      {hubs.length > 0 && (
        <Part title="Most connected">
          <ul>
            {hubs.map(({ note, links }) => (
              <li key={note.path} className={css.line}>
                <NoteLink path={note.path} className="truncate" />
                <span>{plural(links, 'link')}</span>
              </li>
            ))}
          </ul>
        </Part>
      )}

      {playbooks.length > 0 && (
        <Part title="Playbooks">
          <ul>
            {playbooks.map((note) => (
              <li key={note.path} className={css.line}>
                <NoteLink path={note.path} className="truncate" />
                <Button size="small" icon={Play} aria-label={`Run ${note.title}`} onClick={() => openRun({ notePath: note.path })}>
                  Run
                </Button>
              </li>
            ))}
          </ul>
        </Part>
      )}
      {ownSkills.length > 0 && (
        <Part title="Skills" side={ownSkills.length}>
          <ul>
            {ownSkills.slice(0, FEW).map(({ skill, name, line }) => (
              <li key={skill.id} className={cx(css.line, css.skill)}>
                <A to={{ view: 'skills', id: skill.id }} title={line}>
                  <span className="truncate">{name}</span>
                </A>
                <Button size="small" aria-label={`Use this skill: ${name}`} onClick={() => openRun({ skillId: skill.id })}>
                  Use this skill
                </Button>
              </li>
            ))}
          </ul>
          <A to={{ view: 'skills' }} className={css.go}>
            See all skills
          </A>
        </Part>
      )}
    </div>
  );
}
