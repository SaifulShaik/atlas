import { ArrowLeft } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Run } from '../../../shared/types.ts';
import { go, useRoute } from '../../app/router.ts';
import { cx } from '../../lib/cx.ts';
import { isTyping } from '../../lib/keys.ts';
import { useRuns } from '../../store/runs.ts';
import { useUi } from '../../store/ui.ts';
import { A, Button, Empty } from '../../ui/index.ts';
import { DraftView } from './DraftView.tsx';
import { isActive } from './draft.ts';
import { LearnedView } from './Learned.tsx';
import { Queue, type Groups } from './Queue.tsx';
import css from './review.module.css';
import { Over, Working } from './Working.tsx';

const show = (id?: string): void => go({ view: 'review', id }, { replace: true });

const findSkill = (
  <Button onClick={() => go({ view: 'skills' })}>Find a skill</Button>
);

/** The approval desk: what skills have made, and what they are working on. */
export default function ReviewView() {
  const runs = useRuns((state) => state.runs);
  const id = useRoute(({ route }) => (route.view === 'review' ? route.id : undefined));
  const [decidedOpen, setDecidedOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);

  const groups = useMemo<Groups>(
    () => ({
      waiting: runs.filter(({ status }) => status === 'waiting'),
      working: runs.filter(isActive),
      decided: runs.filter((run) => run.status !== 'waiting' && !isActive(run)).sort((a, b) => (b.decidedAt ?? b.finishedAt ?? b.createdAt) - (a.decidedAt ?? a.finishedAt ?? a.createdAt)),
    }),
    [runs],
  );
  // Without a choice in the address, what is on screen stays there when it is done or stopped.
  const [last, setLast] = useState<string>();
  const chosen = runs.find((run) => run.id === id) ?? runs.find((run) => run.id === last) ?? groups.waiting[0] ?? groups.working[0];
  useEffect(() => setLast(chosen?.id), [chosen?.id]);

  // After a decision the page shows another draft, and the button that had the focus is gone.
  const first = useRef(true);
  useEffect(() => {
    // Only when the focus is on the page as a whole, never while somebody types in a window above it.
    if (!first.current && heading.current && document.activeElement?.contains(heading.current)) heading.current.focus();
    first.current = false;
  }, [chosen?.id, chosen?.status]);

  useEffect(() => {
    const order = [...groups.waiting, ...groups.working, ...(decidedOpen ? groups.decided : [])];
    const press = (event: KeyboardEvent): void => {
      const { dialog, palette, capture, run } = useUi.getState();
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || dialog || palette || capture || run || isTyping(event.target)) return;
      const inList = !!list.current?.contains(document.activeElement);
      const step = event.key === 'j' || (inList && event.key === 'ArrowDown') ? 1 : event.key === 'k' || (inList && event.key === 'ArrowUp') ? -1 : 0;
      if (!step || !order.length) return;
      event.preventDefault();
      const at = order.findIndex((run) => run.id === chosen?.id);
      const next = order[Math.min(Math.max(at + step, 0), order.length - 1)]!;
      show(next.id);
      requestAnimationFrame(() => {
        const row = list.current?.querySelector<HTMLElement>('[aria-current="true"]');
        if (inList) row?.focus();
        row?.scrollIntoView({ block: 'nearest' });
      });
    };
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, [groups, decidedOpen, chosen?.id]);

  const next = (done: Run): void => {
    setLast(undefined);
    const at = groups.waiting.findIndex((run) => run.id === done.id);
    show((groups.waiting[at + 1] ?? groups.waiting[at - 1])?.id);
  };

  if (!runs.length) {
    return (
      <div className={css.nothing}>
        <h1>Waiting for you</h1>
        <Empty title="No drafts yet" actions={findSkill}>
          Give a skill one of your notes, and Claude writes a draft. It waits here, and nothing is saved until you say yes.
        </Empty>
      </div>
    );
  }

  return (
    <div className={cx(css.desk, id && css.one)}>
      <div className={css.list} ref={list}>
        <h1>Waiting for you</h1>
        <p className={css.promise}>Nothing is saved until you say yes.</p>
        <Queue groups={groups} runs={runs} chosen={chosen?.id} decidedOpen={decidedOpen} onDecidedOpen={setDecidedOpen} />
      </div>
      <div className={css.detail}>
        <A to={{ view: 'review' }} className={css.back}>
          <ArrowLeft size={16} strokeWidth={1.75} aria-hidden />
          All drafts
        </A>
        {!chosen ? (
          <Empty title="Everything is decided" actions={findSkill}>
            Drafts wait here as soon as a skill has made one.
          </Empty>
        ) : chosen.status === 'waiting' && chosen.learn ? (
          <LearnedView key={chosen.id} run={chosen} heading={heading} others={groups.waiting.length - 1} onDecided={() => next(chosen)} />
        ) : chosen.status === 'waiting' ? (
          <DraftView key={`${chosen.id} ${chosen.mode} ${chosen.draft?.baseRev}`} run={chosen} heading={heading} problem={problem?.id === chosen.id ? problem.text : null} onProblem={(text) => setProblem(text === null ? null : { id: chosen.id, text })} others={groups.waiting.length - 1} onDecided={() => next(chosen)} />
        ) : isActive(chosen) ? (
          <Working key={chosen.id} run={chosen} runs={runs} heading={heading} />
        ) : (
          <Over key={chosen.id} run={chosen} runs={runs} heading={heading} />
        )}
      </div>
    </div>
  );
}
