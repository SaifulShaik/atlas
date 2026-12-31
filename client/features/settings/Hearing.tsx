import { useEffect, useRef, useState } from 'react';
import { onVoiceNews, voiceApp, type VoiceStatus } from '../../lib/macApp.ts';
import { Button } from '../../ui/index.ts';
import css from './settings.module.css';

const WHY: Record<NonNullable<VoiceStatus['why']>, string> = {
  hears: 'Atlas is listening for its name.',
  off: 'Atlas is not listening for its name.',
  battery: 'Atlas cannot hear you right now: the Mac is on battery, and you chose to listen only while it is charging.',
  lowPower: 'Atlas cannot hear you right now: the Mac is in Low Power Mode. You can change that in System Settings, under Battery.',
  call: 'Atlas cannot hear you right now: another app is using the microphone, probably for a call. A website in Chrome counts too.',
  closed: 'Atlas cannot hear you right now: the microphone did not open. It keeps trying by itself.',
};

interface Tried {
  id: number;
  text: string;
  state: 'call' | 'other' | 'learned' | 'common';
}
const SAID: Record<Tried['state'], string> = { call: 'It would have answered.', other: 'It did not notice that you called.', learned: 'It knows this now.', common: 'People say this all day, so it cannot be a call.' };

/** Whether Atlas hears its name, and a way to teach it how this person says it. */
export function Hearing({ status, refresh }: { status: VoiceStatus; refresh: () => void }) {
  const [isTrying, setTrying] = useState(false);
  const [tried, setTried] = useState<Tried[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const next = useRef(0);
  const again = useRef(refresh);
  again.current = refresh;
  // The reasons change by themselves, such as when a call ends.
  useEffect(() => {
    const timer = setInterval(() => !document.hidden && again.current(), 5000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!isTrying) return;
    const leave = onVoiceNews((news) => {
      if (news.kind === 'tried') setTried((list) => [{ id: next.current++, text: news.text, state: news.isCall ? ('call' as const) : ('other' as const) }, ...list].slice(0, 5));
    });
    // The app stops by itself after a while as well.
    const timer = setTimeout(() => setTrying(false), 90_000);
    return () => {
      leave();
      clearTimeout(timer);
      void voiceApp.tryWake(false);
    };
  }, [isTrying]);
  const begin = async (): Promise<void> => {
    const { problem } = await voiceApp.tryWake(true);
    setProblem(problem);
    setTried([]);
    setTrying(!problem);
  };
  const learn = async ({ id, text }: Tried): Promise<void> => {
    const { done } = await voiceApp.learn(text);
    setTried((list) => list.map((one) => (one.id === id ? { ...one, state: done ? 'learned' : 'common' } : one)));
    refresh();
  };
  return (
    <div className={css.hearing}>
      <p role="status" data-hears={status.why === 'hears' || undefined}>
        {WHY[status.why ?? 'off']}
      </p>
      <p className={css.line}>
        <Button size="small" onClick={() => (isTrying ? setTrying(false) : void begin())}>
          {isTrying ? 'Done' : 'Test whether it hears me'}
        </Button>
        {!!status.learned && (
          <Button size="small" onClick={() => void voiceApp.forget().then(refresh)}>
            Forget how I say it
          </Button>
        )}
      </p>
      {isTrying && (
        <>
          <p>Say “Hey Atlas” a few times, from where you usually are, and wait a moment after each. This shows what your Mac understood. If it was wrong, tell Atlas that this was you calling, and it knows it the next time.</p>
          <ul aria-label="What it heard" className={css.heard}>
            {tried.map((one) => (
              <li key={one.id}>
                <q>{one.text}</q>
                <span>{SAID[one.state]}</span>
                {one.state === 'other' && (
                  <Button size="small" onClick={() => void learn(one)}>
                    I said Hey Atlas
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}
