import { BookPlus, Star, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState, type Ref } from 'react';
import type { SkillFile, SkillMeta } from '../../../shared/types.ts';
import { join } from '../../../shared/paths.ts';
import { splitFrontMatter } from '../../../shared/parse.ts';
import { plainName, readDescription } from '../../../shared/skills.ts';
import { api, messageOf } from '../../lib/api.ts';
import { plural } from '../../lib/words.ts';
import { createNote, updateSettings } from '../../store/actions.ts';
import { loadSkills } from '../../store/runs.ts';
import { openRun } from '../../store/ui.ts';
import { useArea, useSettings } from '../../store/vault.ts';
import { Button, IconButton, Problem, Select, Skeleton } from '../../ui/index.ts';
import { withoutRemoteImages } from '../review/draft.ts';
import { playbookText, sourceName, withoutFileLinks } from './library.ts';
import css from './skills.module.css';

const Markdown = lazy(() => import('../notes/Markdown.tsx'));

const MANY = 12;

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <section>
      <h3>{title}</h3>
      <ul className={css.points}>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

/** What the skill's folder holds: its text and its files. */
function Inside({ skill }: { skill: SkillMeta }) {
  const [file, setFile] = useState<SkillFile | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let here = true;
    api.skill(skill.id).then(
      (loaded) => here && setFile(loaded),
      (error: unknown) => here && setProblem(messageOf(error)),
    );
    return () => void (here = false);
  }, [skill.id]);
  const body = useMemo(() => (file ? withoutFileLinks(withoutRemoteImages(splitFrontMatter(file.content).body)) : ''), [file]);

  if (problem) return <Problem>{problem}</Problem>;
  if (!file) return <Skeleton lines={6} label="Opening the skill" />;
  return (
    <>
      {file.meta.hasScripts && <p className={css.scripts}>This skill comes with scripts. Atlas never runs them. Claude can read them, and does by hand what they would do.</p>}
      {file.files.length > 0 && (
        <section>
          <h3>{plural(file.files.length, 'more file')}</h3>
          <ul className={css.files}>
            {(all ? file.files : file.files.slice(0, MANY)).map((path) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
          {!all && file.files.length > MANY && (
            <Button size="small" variant="quiet" onClick={() => setAll(true)}>
              Show all
            </Button>
          )}
        </section>
      )}
      <section>
        <h3>The text Claude follows</h3>
        <div className={css.text}>
          <Suspense fallback={<Skeleton lines={6} />}>
            <Markdown source={body} />
          </Suspense>
        </div>
      </section>
    </>
  );
}

/** One skill: what it is good for, how it works, and the button to use it. */
export function SkillPage({ skill, heading, onClose }: { skill: SkillMeta; heading: Ref<HTMLHeadingElement>; onClose: () => void }) {
  const { areas, folders, skills } = useSettings();
  const area = useArea(skill.area);
  const name = plainName(skill.name);
  const text = useMemo(() => readDescription(skill.description), [skill.description]);
  const starred = skills.starred.includes(skill.id);

  const star = (): void => void updateSettings({ skills: { starred: starred ? skills.starred.filter((id) => id !== skill.id) : [...skills.starred, skill.id] } });
  const sort = async (id: string): Promise<void> => {
    if (await updateSettings({ skills: { areas: { ...skills.areas, [skill.id]: id } } })) await loadSkills(true);
  };
  const save = (): void => void createNote(area ? join(area.folder, 'Playbooks') : folders.inbox, name, playbookText(skill));
  // The same sentence as in the list, but in full.
  const same = (sentence: string): boolean => sentence.startsWith(text.line.replace(/…$/, ''));
  const first = [...text.does, ...text.goodFor].find(same) ?? text.line;

  return (
    <article className={css.page} aria-label={name}>
      <header>
        <p className={css.from}>{skill.source === 'plugin' ? `From the plugin ${sourceName(skill)}` : skill.source === 'vault' ? 'Lives in this vault' : 'Installed by you'}</p>
        <h2 ref={heading} tabIndex={-1}>
          {name}
        </h2>
        <span className={css.tools}>
          <IconButton label={starred ? 'Remove the star' : 'Keep it on top'} icon={Star} aria-pressed={starred} className={starred ? css.starred : undefined} onClick={star} />
          <IconButton label="Close" icon={X} onClick={onClose} />
        </span>
      </header>
      {first && <p className={css.what}>{first}.</p>}
      <div className={css.use}>
        <Button variant="primary" onClick={() => openRun({ skillId: skill.id })}>
          Use this skill
        </Button>
        <Button icon={BookPlus} onClick={save}>
          Save as a playbook
        </Button>
      </div>
      <List title="What it does" items={text.does.filter((sentence) => sentence !== first)} />
      <List title="Good for" items={text.goodFor.filter((sentence) => sentence !== first)} />
      <List title="Not for" items={text.notFor} />
      <details className={css.written}>
        <summary>The description as it was written for Claude</summary>
        <p>{skill.description}</p>
      </details>
      <Select label="Area" value={skill.area ?? ''} hint="Decides where the skill is listed and where its drafts go." onChange={(event) => void sort(event.target.value)}>
        {areas.map(({ id, name: label }) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
        <option value="">Other</option>
      </Select>
      <Inside key={skill.id} skill={skill} />
    </article>
  );
}
