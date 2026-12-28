import { ArrowUp, Square, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useUi } from '../../store/ui.ts';
import { A, Button, IconButton, NoteLink } from '../../ui/index.ts';
import { cx } from '../../lib/cx.ts';
import { begin, finish, interrupt, onStop, say, undo, useTalk, type Entry } from './talk.ts';
import { start } from './checkin.ts';
import css from './talk.module.css';

const close = (): void => useUi.setState({ talk: false });

const EXAMPLES = ["What's my day?", 'Open my calendar and meeting notes for today', 'I ran this morning, and I need to call the bank on Friday'];

/** Words that were typed but not sent. Closing the panel by accident loses nothing. */
let draft = '';

/** A small panel over whatever is open. Mounted only while somebody talks. */
export default function Talk() {
  const { entries, busy } = useTalk();
  const [text, setText] = useState(draft);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let here = true;
    const focused = document.activeElement;
    field.current?.focus();
    void begin().then((found) => here && setProblem(found));
    onStop.add(close);
    const { talk } = useUi.getState();
    if (typeof talk === 'string') start(talk);
    return () => {
      here = false;
      onStop.delete(close);
      finish();
      if (focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => void (draft = text), [text]);
  // The latest words stay in sight.
  useLayoutEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [entries]);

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

  return (
    <section className={css.panel} role="dialog" aria-label="Talk to Atlas" onKeyDown={onKeyDown}>
      <header className={css.head}>
        <h2>Talk to Atlas</h2>
        <IconButton label="End the conversation" icon={X} keys="escape" onClick={close} />
      </header>
      <div ref={log} className={css.log} role="log" aria-label="Conversation" tabIndex={0}>
        {entries.length ? entries.map((entry) => <Line key={entry.id} entry={entry} />) : <Start onPick={send} />}
        {busy && !entries.at(-1)?.text && (
          <p className={css.wait} role="status">
            One moment…
          </p>
        )}
      </div>
      {problem && <p className={css.note}>Clear commands work, but Atlas cannot answer anything else. {problem}</p>}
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
        {busy && !text.trim() ? <IconButton label="Stop the answer" icon={Square} onClick={interrupt} /> : <IconButton label="Send" icon={ArrowUp} type="submit" disabled={!text.trim()} />}
      </form>
    </section>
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
    </div>
  );
}

function Line({ entry }: { entry: Entry }) {
  const { id, who, text, saved, links, isProblem, undone } = entry;
  if (who === 'atlas' && !text) return null;
  return (
    <div className={cx(css.line, who === 'you' && css.you, isProblem && css.problem)}>
      <p>
        <span className="sr-only">{who === 'you' ? 'You: ' : 'Atlas: '}</span>
        {text}
      </p>
      {saved.length > 0 && (
        <div className={cx(css.saved, undone && css.undone)}>
          <ul aria-label={undone ? 'Taken back' : 'Saved'}>
            {saved.map(({ where, what, path }, i) => (
              <li key={i}>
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
