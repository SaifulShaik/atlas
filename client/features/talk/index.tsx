import { ArrowUp, Mic, MicOff, Square, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { hasVoice } from '../../lib/macApp.ts';
import { useDay } from '../../store/day.ts';
import { useTalkState, type TalkState } from '../../store/talk.ts';
import { useUi } from '../../store/ui.ts';
import { A, Button, IconButton, NoteLink } from '../../ui/index.ts';
import { cx } from '../../lib/cx.ts';
import { begin, finish, interrupt, latest, onStop, say, tell, undo, useTalk, wasGreeted, type Entry } from './talk.ts';
import { stopJob, useJob } from './job.ts';
import { Aside } from './Aside.tsx';
import { start } from './checkin.ts';
import { likesVoice, loadModel, startVoice, stopVoice, useVoice } from './voice.ts';
import { unmute } from './mute.ts';
import { findApps } from './windows.ts';
import css from './talk.module.css';

const close = (): void => useUi.setState({ talk: false });

const EXAMPLES = ['Start my day', 'Open my calendar and meeting notes for today', 'I ran this morning, and I need to call the bank on Friday'];

/** Words that were typed but not sent. Closing the panel by accident loses nothing. */
let draft = '';

/** Mounted only while somebody talks. On the stage the words stand below the brain, anywhere else in a small panel. */
export default function Talk({ isStage, isDay = false }: { isStage: boolean; isDay?: boolean }) {
  const { entries, busy } = useTalk();
  const [text, setText] = useState(draft);
  const [problem, setProblem] = useState<string | null>(null);
  const voice = useVoice();
  const aside = useUi((state) => state.aside);
  const called = useUi((state) => state.called);
  const greeted = useUi((state) => state.greeted);
  const field = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let here = true;
    const focused = document.activeElement;
    void findApps();
    void begin().then((found) => here && setProblem(found));
    onStop.add(close);
    const { talk, aside } = useUi.getState();
    // The first question of a check-in waits for the voice.
    const missed = unmute();
    void ((likesVoice() && !aside) || useUi.getState().called !== null ? startVoice() : Promise.resolve()).then(() => {
      if (!here) return;
      if (missed) tell(missed);
      if (typeof talk === 'string') start(talk);
    });
    return () => {
      here = false;
      onStop.delete(close);
      stopVoice();
      finish();
      const wasAside = useUi.getState().aside;
      useUi.setState({ aside: false });
      if (wasAside) return;
      // The side bar was hidden for the stage and lost the focus before this part was loaded.
      const back = focused instanceof HTMLElement && focused !== document.body && focused.isConnected ? focused : document.querySelector<HTMLElement>('[data-talk]');
      back?.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => void (aside || field.current?.focus()), [aside]);
  useEffect(() => {
    if (greeted === null) return;
    wasGreeted(greeted);
    useUi.setState({ greeted: null });
    if (likesVoice()) void startVoice();
  }, [greeted]);
  // "Hey Atlas, what's next?" opens the microphone and is the first thing that was said.
  useEffect(() => {
    if (called === null) return;
    let here = true;
    void startVoice().then(() => {
      if (!here) return;
      useUi.setState({ called: null });
      if (called) void say(called);
    });
    return () => void (here = false);
  }, [called]);
  useEffect(() => void (draft = text), [text]);
  // The latest words stay in sight.
  useLayoutEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [entries, voice.words, isStage, aside]);

  const send = (words = text): void => {
    if (!words.trim()) return;
    setText('');
    void say(words);
    field.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.stopPropagation();
      close();
    }
  };

  if (aside) return <Aside problem={problem} />;
  return (
    <section className={isStage ? cx(css.stage, isDay && css.below) : css.panel} role="dialog" aria-label="Talk to Atlas" onKeyDown={onKeyDown}>
      <header className={css.head}>
        <h2>Talk to Atlas</h2>
        <IconButton label="End the conversation" icon={X} keys="escape" onClick={close} />
      </header>
      <div ref={log} className={css.log} role="log" aria-label="Conversation" tabIndex={0}>
        {entries.length ? (isStage ? latest(entries) : entries).map((entry) => <Line key={entry.id} entry={entry} isDay={isStage && isDay} />) : !(isStage && voice.words) && <Start onPick={send} />}
        {voice.words && (
          <p className={cx(css.you, css.hearing)} data-long={lengthOf(voice.words)} aria-hidden>
            {voice.words}
          </p>
        )}
        {busy && !entries.at(-1)?.text && (
          <p className={css.wait} role="status">
            One moment…
          </p>
        )}
      </div>
      {problem && <p className={css.note}>Clear commands work, but Atlas cannot answer anything else. {problem}</p>}
      {voice.problem && (
        <div className={css.note} role="alert">
          <p>{voice.problem.text}</p>
          {voice.problem.fix === 'download' && (
            <Button size="small" busy={voice.isLoading} onClick={() => void loadModel()}>
              Load Apple's speech model
            </Button>
          )}
        </div>
      )}
      {voice.isOn && <Hearing />}
      <Working />
      <form
        className={css.write}
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <textarea
          ref={field}
          aria-label="What is on your mind?"
          placeholder="What is on your mind?"
          rows={1}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            send();
          }}
        />
        {hasVoice() && <IconButton label={voice.isOn ? 'Stop listening' : 'Talk out loud'} icon={voice.isOn ? MicOff : Mic} onClick={() => (voice.isOn ? stopVoice(true) : void startVoice())} />}
        {busy && !text.trim() ? <IconButton label="Stop the answer" icon={Square} onClick={interrupt} /> : <IconButton label="Send" icon={ArrowUp} type="submit" disabled={!text.trim()} />}
      </form>
    </section>
  );
}

/** What Atlas is doing in the browser, and the way to stop it. */
function Working() {
  const { step } = useJob();
  if (step === null) return null;
  return (
    <div className={css.working} role="status">
      <span>{step}…</span>
      <Button size="small" onClick={stopJob}>
        Stop the job
      </Button>
    </div>
  );
}

/** Long texts get smaller letters on the stage. */
const lengthOf = (text: string): 1 | 2 | undefined => (text.length > 260 ? 2 : text.length > 110 ? 1 : undefined);

const DOING: Record<TalkState, string> = { resting: 'Opening the microphone', listening: 'Listening', thinking: 'Thinking. The microphone is on', speaking: 'Talking. Say something to stop it' };

/** Always there while the microphone is open. */
function Hearing() {
  const { state, level } = useTalkState();
  return (
    <div className={css.hears} data-state={state}>
      <span className={css.level} aria-hidden>
        <span style={{ scale: `${Math.max(0.06, level)} 1` }} />
      </span>
      <p role="status">{DOING[state]}</p>
    </div>
  );
}

function Start({ onPick }: { onPick: (words: string) => void }) {
  return (
    <div className={css.start}>
      <p>Tell it in your own words. Atlas puts tasks, events, steps of your routine and notes where they belong.</p>
      <ul>
        {EXAMPLES.map((words) => (
          <li key={words}>
            <button type="button" onClick={() => onPick(words)}>
              {words}
            </button>
          </li>
        ))}
      </ul>
      {!hasVoice() && <p className={css.where}>Talking out loud works in the Atlas app on a Mac. Here you can type.</p>}
    </div>
  );
}

function Line({ entry, isDay }: { entry: Entry; isDay: boolean }) {
  const { id, who, saved, links, isProblem, undone, lines } = entry;
  // In front of the day only the sentence of the moment is there, like a caption.
  const now = useDay(({ at }) => (isDay && lines && at !== null ? lines[at]?.text : undefined));
  const text = now ?? (isDay && lines ? lines.at(-1)!.text : entry.text);
  if (who === 'atlas' && !text) return null;
  return (
    <div className={cx(css.line, who === 'you' && css.you, isProblem && css.problem)}>
      <p data-long={lengthOf(text)}>
        <span className="sr-only">{who === 'you' ? 'You: ' : 'Atlas: '}</span>
        {text}
      </p>
      {saved.length > 0 && (
        <div className={cx(css.saved, undone && css.undone)}>
          <ul aria-label={undone ? 'Taken back' : 'Saved'}>
            {saved.map(({ where, what, path }, i) => (
              <li key={i} style={{ '--at': i } as CSSProperties}>
                <span>{where}</span>
                {path && !undone ? <NoteLink path={path}>{what}</NoteLink> : <span>{what}</span>}
              </li>
            ))}
          </ul>
          {undone ? (
            <small>Taken back</small>
          ) : (
            <Button size="small" variant="quiet" onClick={() => void undo(id)}>
              Undo
            </Button>
          )}
        </div>
      )}
      {links.length > 0 && (
        <ul className={css.links}>
          {links.map(({ label, to }) => (
            <li key={label}>
              <A to={to}>{label}</A>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
