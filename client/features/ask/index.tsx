import { useEffect, useMemo, useState } from 'react';
import type { AskKind } from '../../../shared/types.ts';
import { latestPlan, leftOver, MAX_HOURS } from '../../../shared/plans.ts';
import { go, useRoute } from '../../app/router.ts';
import { matchesKeys } from '../../lib/keys.ts';
import { today } from '../../lib/time.ts';
import { plural } from '../../lib/words.ts';
import { loadSkills, useRuns } from '../../store/runs.ts';
import { toast } from '../../store/ui.ts';
import { useNotes, useSettings } from '../../store/vault.ts';
import { useKind } from '../../store/workspaces.ts';
import { Button, Check, Page, Problem, Segments, TextArea, TextField, type Segment } from '../../ui/index.ts';
import { ClaudeProblem } from '../skills/ClaudeProblem.tsx';
import css from './ask.module.css';
import { firstForm, keepForm, startAsking, type AskForm } from './form.ts';
import { OpenNotes } from './OpenNotes.tsx';
import { Reads } from './Reads.tsx';

const JOBS: Segment<AskKind>[] = [
  { value: 'question', label: 'Ask a question' },
  { value: 'week', label: 'Plan a week' },
  { value: 'month', label: 'Plan a month' },
  { value: 'fill', label: 'Fill in notes' },
];

const WORDS: Record<AskKind, { label: string; example: string }> = {
  question: { label: 'What do you want to know?', example: 'For example: What have we learned about why people leave?' },
  week: { label: 'Anything to keep in mind? You can leave this empty.', example: 'For example: We want more trials from bakeries. No paid ads.' },
  month: { label: 'Anything to keep in mind? You can leave this empty.', example: 'For example: The new price starts on the 15th.' },
  fill: { label: 'Anything to keep in mind? You can leave this empty.', example: 'For example: Use the numbers from March.' },
};

/** The button says what will happen. */
function action({ kind, fill }: AskForm): string {
  if (kind === 'question') return 'Ask';
  if (kind === 'fill') return fill.length > 1 ? `Fill in ${fill.length} notes` : 'Fill in';
  return kind === 'week' ? 'Plan the week' : 'Plan the month';
}

/** One text field and a few clear jobs. Claude Code does them, and every result waits as a draft. */
export default function AskAtlas() {
  const kind = useKind();
  const { job, area } = useRoute(({ route }) => (route.view === 'ask' ? route : { job: undefined, area: undefined }));
  const claude = useRuns((state) => state.claude);
  const error = useRuns((state) => state.error);
  const settings = useSettings();
  const notes = useNotes();
  const [form, setForm] = useState(firstForm);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const change = (part: Partial<AskForm>): void => setForm((now) => ({ ...now, ...part }));

  useEffect(() => void loadSkills(), []);
  useEffect(() => keepForm(form), [form]);
  // An address such as /ask/week/marketing comes from a button in the brain.
  useEffect(() => {
    if (job) change({ kind: job, ...(area ? { area, reads: job === 'fill' ? 'all' : 'area' } : {}) });
  }, [job, area]);

  // Marketing is for companies. Notes about everyday life get questions and answers.
  const jobs = kind === 'business' ? JOBS : JOBS.filter(({ value }) => value === 'question' || value === 'fill');
  const chosen = jobs.some(({ value }) => value === form.kind) ? form : { ...form, kind: 'question' as const };
  const plan = chosen.kind === 'week' || chosen.kind === 'month';
  const left = useMemo(() => (plan && form.start ? leftOver(latestPlan(notes.values(), settings), form.start).length : 0), [plan, form.start, notes, settings]);
  const hours = Number(form.hours);
  const hoursError = plan && !(hours >= 1 && hours <= MAX_HOURS) ? `From 1 to ${MAX_HOURS} hours.` : null;
  const startError = plan && form.start < today() ? 'Choose today or a later day.' : null;
  const ready =
    !claude?.problem &&
    (chosen.kind !== 'question' || !!form.words.trim()) &&
    (chosen.kind !== 'fill' || form.fill.length > 0) &&
    (chosen.reads !== 'notes' || form.notes.length > 0) &&
    !hoursError &&
    !startError;

  const begin = async (): Promise<void> => {
    if (!ready || busy) return;
    setBusy(true);
    const { runs, problem: failure } = await startAsking(chosen);
    setBusy(false);
    const started = new Set(runs.map(({ notePath }) => notePath));
    // What did not start stays chosen, so nobody has to find it again.
    change({ fill: form.fill.filter((path) => !started.has(path)), ...(failure ? {} : { words: '' }) });
    setProblem(failure && (runs.length ? `${plural(runs.length, 'note')} started, the others did not. ${failure}` : failure));
    if (failure || !runs.length) return;
    keepForm({ ...form, words: '', fill: [] });
    if (runs.length > 1) toast(`${plural(runs.length, 'note')} will be filled in, two at a time.`);
    go({ view: 'review', id: runs[0]!.id });
  };

  return (
    <Page title="Ask Atlas" intro="Claude works with your notes and writes a draft. Nothing is saved until you say yes.">
      <form
        className={css.form}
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
        {claude && <ClaudeProblem claude={claude} />}
        {(problem ?? error) && <Problem>{problem ?? error}</Problem>}
        <Segments label="What to do" value={chosen.kind} options={jobs} onChange={(value) => change({ kind: value })} />
        {chosen.kind === 'fill' && <OpenNotes area={form.area} chosen={form.fill} onArea={(value) => change({ area: value })} onChoose={(fill) => change({ fill })} />}
        <TextArea
          key={chosen.kind}
          label={WORDS[chosen.kind].label}
          rows={4}
          maxLength={20_000}
          className={css.words}
          placeholder={WORDS[chosen.kind].example}
          value={form.words}
          onChange={(event) => change({ words: event.target.value })}
        />
        {plan && (
          <div className={css.line}>
            <TextField label="First day" type="date" min={today()} value={form.start} error={startError} onChange={(event) => change({ start: event.target.value })} />
            <TextField label="Hours a week for marketing" type="number" min={1} max={MAX_HOURS} step={0.5} inputMode="decimal" value={form.hours} error={hoursError} onChange={(event) => change({ hours: event.target.value })} />
          </div>
        )}
        {plan && left > 0 && (
          <label className={css.carry}>
            <Check label={`Take along what the last plan left: ${plural(left, 'open task')}`} checked={form.carry} onChange={(event) => change({ carry: event.target.checked })} />
            Take along what the last plan left: {plural(left, 'open task')}
          </label>
        )}
        <Reads form={chosen} onChange={change} />
        <div className={css.part}>
          <Segments
            label="Which Claude"
            value={form.strong ? 'strong' : 'small'}
            options={[
              { value: 'small', label: 'Small and quick' },
              { value: 'strong', label: 'Large and careful' },
            ]}
            onChange={(value) => change({ strong: value === 'strong' })}
          />
          <p className={css.quiet}>The small one is enough for most things. The large one uses much more of your plan.</p>
        </div>
        <div className={css.end}>
          <Button variant="primary" type="submit" busy={busy} disabled={!ready}>
            {action(chosen)}
          </Button>
          <p className={css.quiet}>This uses your own Claude plan. Claude can read what you chose above and cannot change anything.</p>
        </div>
      </form>
    </Page>
  );
}
