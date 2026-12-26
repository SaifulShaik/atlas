import { useEffect, useState, type Ref } from 'react';
import type { Run } from '../../../shared/types.ts';
import { plural } from '../../lib/words.ts';
import { Button, Problem } from '../../ui/index.ts';
import { About, NoteName } from './About.tsx';
import { stop, tryAgain, undo } from './actions.ts';
import { duration, newerVersion, runTitle } from './draft.ts';
import { Learned } from './Learned.tsx';
import { Reading } from './Reading.tsx';
import css from './review.module.css';

function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

interface RunProps {
  run: Run;
  runs: Run[];
  heading: Ref<HTMLHeadingElement>;
}

/** A run that is still going: what it does right now, for how long, and a way to stop it. */
export function Working({ run, heading }: RunProps) {
  const [stopping, setStopping] = useState(false);
  const now = useNow();
  const waits = run.status === 'queued';
  return (
    <>
      <div className={css.scroll}>
        <div className={css.sheet}>
          <About run={run} title={run.skillName} heading={heading} status={waits ? 'Two others are being worked on. This one starts when there is room.' : undefined} />
          {!waits && (
            <ol className={css.steps} aria-label="Steps so far" aria-live="polite">
              {run.steps.map(({ at, text }, i) => (
                <li key={i} className={i === run.steps.length - 1 ? css.now : undefined}>
                  <time dateTime={new Date(at).toISOString()}>{duration(at - (run.startedAt ?? at))}</time>
                  {text}
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
      <footer className={css.bar}>
        <Button
          busy={stopping}
          onClick={async () => {
            setStopping(true);
            await stop(run);
            setStopping(false);
          }}
        >
          Stop
        </Button>
        {!waits && <span className={css.note}>{duration(now - (run.startedAt ?? now))} so far. You can leave this page.</span>}
      </footer>
    </>
  );
}

/** A run that is over: saved, discarded, stopped or failed. */
export function Over({ run, runs, heading }: RunProps) {
  const [busy, setBusy] = useState(false);
  const newer = newerVersion(run, runs);
  const go = (action: (run: Run) => Promise<void>) => async (): Promise<void> => {
    setBusy(true);
    await action(run);
    setBusy(false);
  };
  const saved = run.learn?.notes.filter(({ savedPath }) => savedPath).length ?? 0;
  const failed = run.status === 'failed' || run.status === 'stopped';
  const status =
    run.status === 'approved' && run.savedPath ? (
      <>
        {run.mode === 'edit' ? 'You applied this to ' : 'You saved this as '}
        <NoteName path={run.savedPath} />.
      </>
    ) : run.status === 'approved' && run.learn ? (
      saved ? `You saved ${saved} of ${plural(run.learn.notes.length, 'summary', 'summaries')}.` : run.learn.found ? 'Nothing is new since the last time, so there is nothing to save.' : 'There are no pages that Claude can read there.'
    ) : run.status === 'stopped' ? (
      'You stopped this. Nothing was changed.'
    ) : run.status === 'rejected' ? (
      newer ? 'A newer version took its place.' : 'You discarded this. Nothing was changed.'
    ) : undefined;
  return (
    <>
      <div className={css.scroll}>
        <div className={css.sheet}>
          <About run={run} title={runTitle(run)} status={status} heading={heading}>
            {run.draft?.summary && <p className={css.summary}>{run.draft.summary}</p>}
          </About>
          {run.status === 'failed' && <Problem>{run.error ?? 'It stopped before it was done.'}</Problem>}
          {run.draft && <Reading content={run.draft.content} />}
          {run.learn && <Learned learn={run.learn} />}
        </div>
      </div>
      {(failed || (!newer && (run.draft || run.learn?.notes.length))) && (
        <footer className={css.bar}>
          <Button busy={busy} onClick={go(failed ? tryAgain : undo)}>
            {failed ? 'Try again' : run.status === 'rejected' ? 'Bring it back' : 'Undo'}
          </Button>
          <span className={css.note}>{failed ? (run.learn ? 'Goes on with what was not read yet.' : run.ask ? 'Starts again with the same choices and words.' : 'Starts again with the same skill, note and words.') : run.learn ? (run.status === 'rejected' ? 'The summaries wait for you again.' : 'New notes go to the trash, changed ones get their earlier text back.') : run.status === 'rejected' ? 'The draft waits for you again.' : run.mode === 'edit' ? 'The note gets its earlier text back.' : 'The note goes to the trash, and the draft waits again.'}</span>
        </footer>
      )}
    </>
  );
}
