import { useEffect, useState } from 'react';
import { updateSettings } from '../../store/actions.ts';
import { loadSkills, useRuns } from '../../store/runs.ts';
import { useSettings } from '../../store/vault.ts';
import { A, Button, Problem, Skeleton } from '../../ui/index.ts';
import { save } from './save.ts';
import { SavedField } from './SavedField.tsx';
import css from './settings.module.css';

/** The same names the server accepts. Others would be dropped without a word. */
const modelProblem = (model: string): string | null => (/^[\w.:[\]-]{0,80}$/.test(model) ? null : 'Use letters, numbers, dots and dashes.');

export function SkillSettings() {
  const { claude, skills, error } = useRuns();
  const { model } = useSettings().skills;
  const [looking, setLooking] = useState(false);
  useEffect(() => void loadSkills(), []);

  const look = async (): Promise<void> => {
    setLooking(true);
    await loadSkills(true);
    setLooking(false);
  };
  const again = (
    <Button size="small" busy={looking} onClick={() => void look()}>
      Look again
    </Button>
  );
  return (
    <>
      <div className={css.item}>
        <h3>Claude Code</h3>
        {error ? (
          <Problem action={again}>{error}</Problem>
        ) : !claude ? (
          <Skeleton lines={1} label="Looking for Claude Code" />
        ) : claude.found && !claude.problem ? (
          <p className={css.line}>
            Found{claude.version && `, version ${claude.version}`}. {skills && <A to={{ view: 'skills' }}>{skills.length === 1 ? '1 skill' : `${skills.length} skills`}</A>}
            {again}
          </p>
        ) : (
          <p className={css.line}>
            {claude.problem ?? 'Claude Code was not found.'} Atlas needs it to use your skills. Everything else works without it.
            {again}
          </p>
        )}
      </div>
      <SavedField
        label="Model"
        hint="Leave this empty for the model that Claude Code uses by default. Otherwise write a short name such as sonnet or opus, or the full name of a model."
        placeholder="Default"
        value={model}
        maxLength={80}
        check={modelProblem}
        save={(text) => save({ skills: { model: text } })}
      />
      {model && (
        <p>
          <Button size="small" onClick={() => void updateSettings({ skills: { model: '' } })}>
            Use the default model
          </Button>
        </p>
      )}
      <div className={css.item}>
        <h3>What a skill may do</h3>
        <ul className={css.facts}>
          <li>It can read the notes and files in this folder while it works on a draft.</li>
          <li>It cannot change or delete anything, run programs or open websites.</li>
          <li>Its draft waits for you. Nothing is saved until you approve it.</li>
          <li>What it reads goes to Claude through your own Claude Code account.</li>
        </ul>
      </div>
    </>
  );
}
