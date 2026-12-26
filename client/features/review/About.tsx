import { ChevronRight } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import type { Run } from '../../../shared/types.ts';
import { titleOf } from '../../../shared/paths.ts';
import { useNotes } from '../../store/vault.ts';
import { A, NoteLink, Tip, TimeAgo } from '../../ui/index.ts';
import { duration, money } from './draft.ts';
import css from './review.module.css';

/** The name of a note, as a link while it exists. */
export function NoteName({ path }: { path: string }) {
  return useNotes().has(path) ? <NoteLink path={path}>{titleOf(path)}</NoteLink> : <span>{titleOf(path)}</span>;
}

/** Which skill, on which note, when, how long and for how much. */
function Facts({ run }: { run: Run }) {
  const time = run.startedAt && run.finishedAt ? run.finishedAt - run.startedAt : null;
  return (
    <p className={css.facts}>
      <span>
        <A to={{ view: 'skills', id: run.skillId }}>{run.skillName}</A>
        {run.notePath && (
          <>
            {' on '}
            <NoteName path={run.notePath} />
          </>
        )}
      </span>
      <TimeAgo time={run.createdAt} />
      {time !== null && <span>took {duration(time)}</span>}
      {run.costUsd !== null && (
        <Tip text="What this would cost at API prices. With a Claude plan it counts towards your limits instead." side="bottom">
          <span tabIndex={0}>{money(run.costUsd)}</span>
        </Tip>
      )}
    </p>
  );
}

/** Head of a run: its name, the facts, and what the founder asked for. */
export function About({ run, title, status, heading, children }: { run: Run; title: string; status?: ReactNode; heading?: Ref<HTMLHeadingElement>; children?: ReactNode }) {
  const steps = run.steps.length > 0 && !['queued', 'running'].includes(run.status);
  return (
    <header className={css.about}>
      <Facts run={run} />
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {status && <p className={css.status}>{status}</p>}
      {children}
      <details className={css.more}>
        <summary>
          <ChevronRight size={15} strokeWidth={1.75} aria-hidden />
          What you asked{steps && ', and what Claude read'}
        </summary>
        <p className={css.asked}>{run.instruction}</p>
        {steps && (
          <ol className={css.steps}>
            {run.steps.map(({ at, text }, i) => (
              <li key={i}>
                <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
                {text}
              </li>
            ))}
          </ol>
        )}
      </details>
    </header>
  );
}
