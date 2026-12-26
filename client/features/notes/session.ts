import { Annotation, Transaction, type EditorState, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { useEffect } from 'react';
import { createStore, useStore } from 'zustand';
import type { NoteMeta, NotePath } from '../../../shared/types.ts';
import { titleOf } from '../../../shared/paths.ts';
import { currentRoute, useRoute } from '../../app/router.ts';
import { api, ApiFailure, messageOf } from '../../lib/api.ts';
import { keepPageWhile } from '../../lib/letGo.ts';
import { load, store } from '../../lib/storage.ts';
import { timeAgo } from '../../lib/time.ts';
import { unsaved } from '../../store/actions.ts';
import { followTabs, onMoved, useTabs } from '../../store/tabs.ts';
import { toast } from '../../store/ui.ts';
import { applyNotes, useVault } from '../../store/vault.ts';
import { draftOf, isKept, keepDraft } from './drafts.ts';
import { frontField, joinFile, setFront, splitFile } from './editor/front.ts';
import { makeState } from './editor/setup.ts';
import { changesBetween } from './merge.ts';
import { placeInEditor, scrollerOf, showInEditor } from './place.ts';
import { Saver, type SaveStatus, type Version } from './saving.ts';

export interface SessionInfo {
  phase: 'loading' | 'ready' | 'failed';
  /** Why the note could not be opened. */
  problem: string | null;
  status: SaveStatus;
  /** Shows the finished page instead of the editor. */
  reading: boolean;
  /** The properties block, "---" lines included. */
  front: string;
  /** Goes up with every change of the text. */
  edits: number;
}

/** Changes that come from the disk. They are not saved again and Undo skips them. */
const outside = Annotation.define<boolean>();

/** Browsers refuse bigger requests while a page closes. */
const KEEPALIVE_LIMIT = 60_000;

/** One open note: its text with undo history, and what is saved of it. */
export class Session {
  path: NotePath;
  /** False after its tab was closed. */
  open = true;
  view: EditorView | null = null;
  readonly info;
  #state: EditorState | null = null;
  #saver: Saver | null = null;
  #lineBreak = '\n';
  #loading: Promise<void> | null = null;

  constructor(path: NotePath) {
    this.path = path;
    this.info = createStore<SessionInfo>()(() => ({ phase: 'loading', problem: null, status: { kind: 'saved' }, reading: readingPaths().includes(path), front: '', edits: 0 }));
  }

  get state(): EditorState | null {
    return this.view?.state ?? this.#state;
  }

  /** The whole file as it is right now. */
  get text(): string {
    const { state } = this;
    return state ? joinFile(state.field(frontField), state.doc.toString()) : '';
  }

  /** Shows this note in an editor that may have shown another one before. */
  attach(view: EditorView): void {
    if (this.#state) view.setState(this.#state);
    this.view = view;
  }

  detach(): void {
    this.#state = this.state;
    this.view = null;
  }

  load(): Promise<void> {
    this.#loading ??= this.#load().finally(() => (this.#loading = null));
    return this.#loading;
  }

  async #load(): Promise<void> {
    if (this.#saver) return;
    try {
      const { content, meta } = await api.readNote(this.path);
      this.#open({ content, rev: meta.rev });
    } catch (error) {
      this.info.setState({ phase: 'failed', problem: messageOf(error) });
    }
  }

  #open(version: Version): void {
    if (version.content.includes('\r\n')) this.#lineBreak = '\r\n';
    const { front, body } = splitFile(version.content.replace(/\r\n?/g, '\n'));
    this.#state = makeState(this, body, front);
    this.#saver = new Saver(version, {
      read: () => this.text,
      show: (text) => this.#show(text),
      save: (content, baseRev, keepalive) => this.#put(content, baseRev, keepalive),
      load: async () => {
        const { content, meta } = await api.readNote(this.path);
        return { content, rev: meta.rev };
      },
      keep: (draft) => keepDraft(this.path, draft),
      onStatus: (status) => this.#onStatus(status),
      onMerge: () => toast(`"${titleOf(this.path)}" also changed somewhere else. Both changes are in the note now.`),
    });
    const draft = draftOf(this.path);
    if (draft && this.#saver.restore(draft) && this.#saver.status.kind !== 'conflict') {
      toast(`Brought back text in "${titleOf(this.path)}" that was not saved ${timeAgo(draft.at)}.`, {
        action: { label: 'Use the saved version', run: () => this.replace(version.content) },
      });
    }
    this.info.setState({ phase: 'ready', problem: null, front: this.#state.field(frontField) });
  }

  /** Changes the text or the properties, whether or not the note is on screen. */
  dispatch(spec: TransactionSpec): void {
    if (this.view) this.view.dispatch(spec);
    else if (this.#state) {
      const transaction = this.#state.update(spec);
      this.#state = transaction.state;
      this.noticed([transaction]);
    }
  }

  /** The editor reports every change here. */
  noticed(transactions: readonly Transaction[]): void {
    const changed = transactions.filter((transaction) => transaction.docChanged || transaction.effects.some((effect) => effect.is(setFront)));
    if (!changed.length) return;
    this.info.setState(({ edits }) => ({ edits: edits + 1, front: this.state!.field(frontField) }));
    if (changed.some((transaction) => !transaction.annotation(outside))) this.#saver?.changed();
  }

  /** Swaps the whole text. People can undo it. */
  replace(content: string): void {
    this.#show(content, false);
  }

  #show(text: string, fromDisk = true): void {
    const { state, view } = this;
    if (!state) return;
    const { front, body } = splitFile(text.replace(/\r\n?/g, '\n'));
    const changes = state.changes(changesBetween(state.doc.toString(), body));
    // The words someone is reading stay where they are, whatever changed above them.
    const scroller = view && scrollerOf(view.dom);
    const place = scroller && placeInEditor(view, scroller);
    const anchor = place && place.top === null ? changes.mapPos(state.doc.line(place.line).from) : null;
    this.dispatch({
      changes,
      effects: front === state.field(frontField) ? [] : setFront.of(front),
      annotations: fromDisk ? [Transaction.addToHistory.of(false), outside.of(true)] : [],
    });
    if (anchor !== null) showInEditor(view!, scroller!, { ...place!, line: this.state!.doc.lineAt(anchor).number });
  }

  setFront(front: string): void {
    this.dispatch({ effects: setFront.of(front), userEvent: 'input' });
  }

  setReading(reading: boolean): void {
    this.info.setState({ reading });
    rememberReading(this.path, reading);
  }

  /** Saves now. Fails when that is not possible. */
  save = (): Promise<void> => {
    this.#tidyFront();
    return this.#saver?.save() ?? Promise.resolve();
  };

  /** Saves now if there is anything to save. A problem shows up in the status. */
  flush(): void {
    if (this.#saver && this.#saver.status.kind !== 'saved') void this.save().catch(() => {});
  }

  leave(): void {
    this.#saver?.leave();
  }

  decide(keep: 'mine' | 'theirs'): Promise<void> {
    return this.#saver?.decide(keep) ?? Promise.resolve();
  }

  /** The tab is gone. Saves what is left; text that cannot be saved stays in this browser. */
  close(): void {
    this.open = false;
    this.setReading(false);
    const status = this.#saver?.status.kind;
    if (!status || status === 'saved') return;
    this.save().catch((error: unknown) => {
      sessions.delete(this.path);
      toast(`"${titleOf(this.path)}" is not saved: ${messageOf(error)} The text comes back when you open the note again.`, { kind: 'error' });
    });
  }

  /** Compares with what the server knows about the file. */
  check(meta: NoteMeta | undefined = useVault.getState().notes.get(this.path)): void {
    const saver = this.#saver;
    if (!meta || !this.open) return;
    if (!saver) {
      if (this.info.getState().phase === 'failed') void this.load();
    } else if (saver.status.kind === 'gone') {
      if (meta.rev !== saver.rev) void saver.refresh().catch(() => {});
    } else if (meta.rev !== saver.rev && saver.status.kind !== 'saving') void saver.refresh().catch(() => {});
    else if (saver.status.kind === 'failed') this.flush();
  }

  /** The file disappeared. Another app may have renamed it: then a note with the same text shows up. */
  vanished(before: Map<NotePath, NoteMeta>): void {
    const { path } = this;
    setTimeout(() => {
      const { notes } = useVault.getState();
      if (sessions.get(path) !== this || notes.has(path)) return;
      const twin = [...notes.values()].find((note) => note.rev === this.#saver?.rev && !before.has(note.path));
      if (twin) followTabs({ [path]: twin.path });
      else this.#saver?.gone();
    }, 700);
  }

  /** Properties typed as text at the very top belong above the text, as they will after a reload. */
  #tidyFront(): void {
    const { state } = this;
    if (!state || state.field(frontField) || state.doc.line(1).text.trimEnd() !== '---') return;
    const { front, body } = splitFile(state.doc.toString());
    const inside = state.selection.main.head < front.length && this.view?.hasFocus;
    if (front && !inside) this.dispatch({ changes: { from: 0, to: state.doc.length - body.length }, effects: setFront.of(front) });
  }

  async #put(content: string, baseRev: string | null, keepalive: boolean): Promise<NoteMeta> {
    const { path } = this;
    const written = this.#lineBreak === '\n' ? content : content.replaceAll('\n', this.#lineBreak);
    try {
      const meta = await api.saveNote(path, written, baseRev, keepalive && written.length < KEEPALIVE_LIMIT);
      // News from the server can overtake this answer. The newest version wins.
      if ((useVault.getState().notes.get(path)?.modified ?? 0) <= meta.modified) applyNotes([meta], []);
      return meta;
    } catch (error) {
      const moved = error instanceof ApiFailure && error.code === 'not_found' && path !== this.path;
      if (moved) return this.#put(content, baseRev, keepalive);
      throw error;
    }
  }

  #onStatus(status: SaveStatus): void {
    this.info.setState({ status });
    if (status.kind === 'saved') {
      unsaved.delete(this.path);
      queueMicrotask(() => this.check());
    } else unsaved.set(this.path, this.save);
  }
}

const readingPaths = (): NotePath[] => load<NotePath[]>('reading', []);

/** Notes that open as a finished page. */
function rememberReading(path: NotePath, reading: boolean): void {
  const others = readingPaths().filter((other) => other !== path);
  store('reading', reading ? [...others, path] : others);
}

const sessions = new Map<NotePath, Session>();

/** The session of a note that is already open. */
export const sessionOf = (path: NotePath): Session | undefined => sessions.get(path);

/** Opens a note, or returns the session it already has. */
export function useSession(path: NotePath): Session {
  let session = sessions.get(path);
  if (!session) sessions.set(path, (session = new Session(path)));
  useEffect(() => {
    session.open = true;
    void session.load().then(() => session.check());
  }, [session]);
  return session;
}

export const useInfo = <T>(session: Session, pick: (info: SessionInfo) => T): T => useStore(session.info, pick);

const idle = createStore<SessionInfo>()(() => ({ phase: 'ready', problem: null, status: { kind: 'saved' }, reading: false, front: '', edits: 0 }));

/** True while a note has text that is not on disk, also when its tab was not opened since the last reload. */
export const useUnsaved = (path: NotePath): boolean => useStore(sessions.get(path)?.info ?? idle, ({ status }) => status.kind !== 'saved') || (!sessions.has(path) && !!draftOf(path));

onMoved.add((moved) => {
  for (const [from, to] of Object.entries(moved)) {
    const session = sessions.get(from);
    if (!session || from === to) continue;
    sessions.delete(from);
    sessions.set(to, session);
    session.path = to;
    const { status, reading } = session.info.getState();
    unsaved.delete(from);
    if (status.kind !== 'saved') unsaved.set(to, session.save);
    if (reading) {
      rememberReading(from, false);
      rememberReading(to, true);
    }
  }
});

useVault.subscribe(({ notes, online }, before) => {
  if (notes === before.notes && online === before.online) return;
  for (const [path, session] of sessions) {
    if (before.notes.has(path) && !notes.has(path)) session.vanished(before.notes);
    else session.check(notes.get(path));
  }
});

/** So many closed notes keep their text and undo history, for the way back. */
const CLOSED = 12;

function closeUnused(): void {
  const { tabs } = useTabs.getState();
  const route = currentRoute();
  for (const [path, session] of sessions) {
    const used = tabs.includes(path) || (route.view === 'note' && route.path === path);
    if (session.open && !used) session.close();
  }
  const closed = [...sessions.values()].filter((session) => !session.open && !session.view);
  for (const { path } of closed.slice(0, -CLOSED)) sessions.delete(path);
}
useTabs.subscribe(closeUnused);
useRoute.subscribe(closeUnused);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') for (const session of sessions.values()) session.leave();
});
// The browser asks before it closes the page, but only when the text would really be lost.
addEventListener('beforeunload', (event) => {
  const lost = [...sessions.values()].some(({ info, path }) => /^(?:failed|conflict|gone)$/.test(info.getState().status.kind) && !isKept(path));
  if (lost) event.preventDefault();
});
keepPageWhile(() => [...sessions.values()].some(({ info }) => info.getState().status.kind !== 'saved'));
addEventListener('pagehide', () => {
  for (const session of sessions.values()) session.leave();
});
