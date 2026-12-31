import { useEffect } from 'react';
import { buddyApp } from '../../lib/macApp.ts';
import { useDay } from '../../store/day.ts';
import { useUi } from '../../store/ui.ts';
import { useJob } from './job.ts';
import { latest, useTalk } from './talk.ts';
import { useVoice } from './voice.ts';

/** Nothing in this window. The little figure of the Mac app shows what was said last, and hears about every change. */
export function Aside({ problem }: { problem: string | null }) {
  const { entries, busy } = useTalk();
  const { step } = useJob();
  const voice = useVoice();
  const caption = useDay(({ lines, at }) => (at === null ? undefined : lines[at]?.text));
  const recent = latest(entries);
  const last = recent.findLast(({ who }) => who === 'atlas');
  const you = recent.find(({ who }) => who === 'you')?.text ?? '';
  const answers = recent.filter(({ who, text }) => who === 'atlas' && text).map(({ text }) => text);
  const atlas = last?.lines ? (caption ?? last.lines.at(-1)!.text) : answers.join('\n\n');
  const trouble = voice.problem ? `${voice.problem.text}${voice.problem.fix ? ' Open the window of Atlas to load it.' : ''}` : problem && `Clear commands work, but Atlas cannot answer anything else. ${problem}`;
  const undo = !!last?.saved.length && !last.undone;

  useEffect(() => {
    void buddyApp.show({ you, atlas, step: step ?? '', problem: trouble ?? '', busy, on: voice.isOn, undo });
  }, [you, atlas, step, trouble, busy, voice.isOn, undo]);
  // Going on in the window takes the words along at once.
  useEffect(() => () => void buddyApp.close(!!useUi.getState().talk), []);
  return null;
}
