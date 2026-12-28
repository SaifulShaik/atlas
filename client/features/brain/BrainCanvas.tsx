import { useEffect, useRef, useState } from 'react';
import { useResolvedTheme } from '../../app/theme.ts';
import { cx } from '../../lib/cx.ts';
import { useTalkState } from '../../store/talk.ts';
import css from './canvas.module.css';
import { loadBrain } from './load.ts';
import { Stage } from './stage.ts';
import type { BrainCanvasProps } from './types.ts';

/** The dotted brain. Load it with lazy(): it brings the 3D library with it. */
export default function BrainCanvas({ label, className, ...props }: BrainCanvasProps) {
  const host = useRef<HTMLDivElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const theme = useResolvedTheme((state) => state.theme);

  useEffect(() => {
    let made: Stage | null = null;
    let gone = false;
    void loadBrain().then((brain) => {
      // The elements go a moment before the cleanup runs.
      if (gone || !host.current || !names.current) return;
      made = new Stage(host.current, names.current, brain);
      setStage(made);
    });
    return () => {
      gone = true;
      made?.destroy();
      setStage(null);
    };
  }, []);

  // The stage compares old and new wishes itself, so it gets them after every render.
  useEffect(() => stage?.set(props));
  useEffect(() => stage?.repaint(), [stage, theme]);
  // The voice changes ten times a second, so it goes past React.
  const follows = props.talk !== undefined;
  useEffect(() => {
    if (!stage || !follows) return;
    let { landed } = useTalkState.getState();
    const hear = (now: ReturnType<typeof useTalkState.getState>): void => {
      stage.hear(now.state, now.level);
      if (now.landed !== landed) stage.land((landed = now.landed));
    };
    hear(useTalkState.getState());
    return useTalkState.subscribe(hear);
  }, [stage, follows]);

  // "application" lets screen readers pass the arrow keys on.
  const live = props.interactive !== false;
  // The names of the red regions, for tests and for style sheets.
  const red = Object.keys(props.red ?? {}).sort().join(' ') || undefined;
  return (
    <div ref={host} role={live ? 'application' : 'img'} aria-label={label} tabIndex={live ? 0 : undefined} data-red={red} className={cx(css.stage, live && css.interactive, className)}>
      <div ref={names} className={css.names} aria-hidden />
    </div>
  );
}
