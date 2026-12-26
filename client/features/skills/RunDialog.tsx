import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { RunMode } from '../../../shared/types.ts';
import { makeFinder } from '../../../shared/fuzzy.ts';
import { splitFrontMatter } from '../../../shared/parse.ts';
import { go } from '../../app/router.ts';
import { api, messageOf } from '../../lib/api.ts';
import { matchesKeys } from '../../lib/keys.ts';
import { unsaved } from '../../store/actions.ts';
import { lastOpened } from '../../store/recent.ts';
import { loadSkills, putRun, useRuns } from '../../store/runs.ts';
import { toast, useUi } from '../../store/ui.ts';
import { isTemplate, useVault } from '../../store/vault.ts';
import { AreaDot, Button, Dialog, Marked, Problem, Segments, Skeleton, TextArea } from '../../ui/index.ts';
import { ClaudeProblem } from './ClaudeProblem.tsx';
import { exampleFor, findSkill, listSkills, makeSkillFinder, playbookSkill, suggestSkills } from './library.ts';
import { Picker } from './Picker.tsx';
import css from './run.module.css';

const close = (): void => useUi.setState({ run: null });

/** Words that were typed but not used, so that closing the window by accident loses nothing. */
let kept = { for: '', words: '' };

/** Asks what a skill should do and on which note, then starts it. Mounted only while it is open. */
export default function RunDialog() {
  const asked = useUi((state) => state.run)!;
  const { skills, claude, error } = useRuns();
  const { notes, settings } = useVault();
  const list = useMemo(() => listSkills(skills ?? []), [skills]);

  const start = asked.notePath ? notes.get(asked.notePath) : undefined;
  // A playbook says what to do. The note to work on is another one.
  const playbook = start && playbookSkill(start) ? start : undefined;
  const wanted = asked.skillId ?? (playbook && playbookSkill(playbook)) ?? null;
  const purpose = `${wanted} ${asked.notePath}`;

  const [skillId, setSkillId] = useState(wanted);
  const [notePath, setNotePath] = useState<string | null>(playbook ? null : (asked.notePath ?? null));
  const [words, setWords] = useState(asked.instruction ?? (kept.for === purpose ? kept.words : ''));
  const [mode, setMode] = useState<RunMode>('new');
  const [picking, setPicking] = useState<'skill' | 'note' | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const skillButton = useRef<HTMLButtonElement>(null);
  const noteButton = useRef<HTMLButtonElement>(null);

  useEffect(() => void loadSkills(), []);
  useEffect(() => {
    if (!playbook || asked.instruction !== undefined) return;
    api.readNote(playbook.path).then(
      ({ content }) => setWords((typed) => typed || splitFrontMatter(content).body.trim()),
      (failure: unknown) => setProblem(messageOf(failure)),
    );
  }, []);

  const chosen = skillId ? list.find(({ skill }) => skill.id === findSkill(skills ?? [], skillId)?.id) : undefined;
  const missing = skillId !== null && skills !== null && !chosen;
  const note = notePath ? notes.get(notePath) : undefined;

  const findSkills = useMemo(() => {
    const search = makeSkillFinder(list);
    const { starred } = settings.skills;
    const fitting = note ? suggestSkills(note, list, starred, 8) : [];
    const first = fitting.length ? fitting : list.filter(({ skill }) => starred.includes(skill.id));
    return (query: string) => (query.trim() ? search(query) : first.length ? first : list).slice(0, 60).map(({ skill, name, line }) => ({ key: skill.id, title: name, detail: line, area: skill.area }));
  }, [list, note, settings]);

  const findNotes = useMemo(() => {
    const all = [...notes.values()].filter((one) => !isTemplate(one.path, settings) && !playbookSkill(one));
    const search = makeFinder(all, (one) => ({ name: one.title, also: one.aliases, place: one.folder, time: one.modified }));
    const recent = [...all].sort((a, b) => Math.max(lastOpened(b.path), b.modified) - Math.max(lastOpened(a.path), a.modified)).slice(0, 8);
    return (query: string) =>
      (query.trim() ? search(query, 40) : recent.map((item) => ({ item, ranges: [] }))).map(({ item, ranges }) => ({
        key: item.path,
        title: <Marked text={item.title} ranges={ranges} />,
        detail: item.folder.replaceAll('/', ' / '),
        area: item.area,
      }));
  }, [notes, settings]);

  const stopPicking = (): void => {
    const from = picking;
    flushSync(() => setPicking(null));
    (from === 'skill' ? skillButton : noteButton).current?.focus();
  };

  const leave = (): void => {
    kept = { for: purpose, words: asked.instruction === undefined ? words : '' };
    close();
  };

  const ready = !!chosen && !!words.trim() && !claude?.problem && !picking;
  const begin = async (): Promise<void> => {
    if (!ready || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      // Claude reads the files, so what is still being typed has to be in them.
      await Promise.all(Array.from(unsaved.values(), (save) => save()));
      const run = await api.startRun({ skillId: chosen.skill.id, notePath, instruction: words.trim(), mode: note ? mode : 'new', ...(asked.revises ? { revises: asked.revises } : {}) });
      putRun(run);
      kept = { for: '', words: '' };
      close();
      toast(`"${run.skillName}" is working on it.`, { action: { label: 'Watch', run: () => go({ view: 'review', id: run.id }) } });
    } catch (failure) {
      setProblem(messageOf(failure));
      setBusy(false);
    }
  };

  return (
    <Dialog label="Use a skill" onClose={leave} wide high>
      <form
        className={css.window}
        onSubmit={(event) => {
          event.preventDefault();
          void begin();
        }}
        onKeyDown={(event) => {
          if (!matchesKeys(event.nativeEvent, 'mod+enter')) return;
          event.preventDefault();
          void begin();
        }}
      >
        <h2>{playbook ? playbook.title : 'Use a skill'}</h2>
        {claude && <ClaudeProblem claude={claude} />}
        {(error ?? problem) && <Problem>{problem ?? error}</Problem>}

        <div className={css.part} role="group" aria-label="Skill">
          <span className={css.label}>Skill</span>
          {!skills && !error ? (
            <Skeleton lines={1} label="Looking for your skills" />
          ) : picking === 'skill' || (!skillId && picking !== 'note') ? (
            <Picker
              label="Skill"
              placeholder="Find a skill"
              find={findSkills}
              suggested={note ? `Could fit "${note.title}"` : 'Suggestions'}
              none="No skill fits these words."
              onPick={(id) => {
                setSkillId(id);
                setPicking(null);
              }}
              onClose={skillId ? stopPicking : leave}
            />
          ) : (
            <div className={css.chosen}>
              {chosen && <AreaDot id={chosen.skill.area} />}
              <span>
                <strong>{chosen?.name ?? (skillId ? `"${skillId}" is not on this computer` : 'None yet')}</strong>
                {chosen && <span>{chosen.line}</span>}
                {missing && <span>Choose another skill for this.</span>}
              </span>
              <Button size="small" ref={skillButton} onClick={() => setPicking('skill')}>
                {chosen ? 'Change' : 'Choose'}
              </Button>
            </div>
          )}
        </div>

        <TextArea
          label="What should it do?"
          rows={4}
          maxLength={20_000}
          className={css.words}
          autoFocus={!!skillId}
          placeholder={`For example: ${exampleFor(chosen?.skill.area ?? note?.area ?? null)}`}
          value={words}
          onChange={(event) => setWords(event.target.value)}
        />

        <div className={css.part} role="group" aria-label="Note">
          <span className={css.label}>Note to work with</span>
          {picking === 'note' ? (
            <Picker
              label="Note"
              placeholder="Find a note"
              find={findNotes}
              suggested="Recent notes"
              none="No note has this name."
              onPick={(path) => {
                setNotePath(path);
                stopPicking();
              }}
              onClose={stopPicking}
            />
          ) : (
            <div className={css.chosen}>
              {note && <AreaDot id={note.area} />}
              <span>
                <strong>{note?.title ?? 'None'}</strong>
                <span>{note ? note.folder.replaceAll('/', ' / ') : 'Claude can still look around in all your notes.'}</span>
              </span>
              {note && (
                <Button size="small" variant="quiet" onClick={() => setNotePath(null)}>
                  Remove
                </Button>
              )}
              <Button size="small" ref={noteButton} onClick={() => setPicking('note')}>
                {note ? 'Change' : 'Choose'}
              </Button>
            </div>
          )}
          {note && picking !== 'note' && (
            <Segments
              label="Result"
              value={mode}
              options={[
                { value: 'new', label: 'Write a new note' },
                { value: 'edit', label: 'Suggest changes to this note' },
              ]}
              onChange={setMode}
            />
          )}
        </div>

        <p className={css.promise}>This uses your own Claude plan. Claude can read this vault and the files of the skill, nothing else, and nothing is saved before you say yes.</p>
        <div className={css.actions}>
          <Button onClick={leave}>Cancel</Button>
          <Button variant="primary" type="submit" busy={busy} disabled={!ready}>
            Start
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
