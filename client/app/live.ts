import type { ServerEvent } from '../../shared/types.ts';
import { api, messageOf } from '../lib/api.ts';
import { ON_PHONE } from '../lib/phone.ts';
import { ofWorkspace } from '../lib/workspace.ts';
import { loadPhone, setPhone } from '../store/phone.ts';
import { loadRuns, putRun } from '../store/runs.ts';
import { applyNotes, useVault } from '../store/vault.ts';
import { followTabs, useTabs } from '../store/tabs.ts';
import { loadWorkspaces, pageIsOver, useWorkspaces } from '../store/workspaces.ts';

/** Other parts of the app can listen to server events too. */
const listeners = new Set<(event: ServerEvent) => void>();

export function onServerEvent(listener: (event: ServerEvent) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What arrives while a list is on its way. The list can be older than this news, so the news counts again after it. */
const missed = new Set<ServerEvent[]>();

async function thenCatchUp(load: () => Promise<void>): Promise<void> {
  const news: ServerEvent[] = [];
  missed.add(news);
  try {
    await load();
  } finally {
    missed.delete(news);
  }
  news.forEach(apply);
}

export const loadVault = (): Promise<void> => thenCatchUp(readVault);

async function readVault(): Promise<void> {
  try {
    const { vault, settings, notes, folders } = await api.vault();
    useVault.setState({ status: 'ready', error: null, info: vault, settings, notes: new Map(notes.map((note) => [note.path, note])), folders });
    // Tabs belong to one vault. Forget the ones that are not in this one.
    const known = useVault.getState().notes;
    const stale = useTabs.getState().tabs.filter((path) => !known.has(path));
    if (stale.length) followTabs({}, stale);
  } catch (error) {
    useVault.setState((state) => (state.status === 'ready' ? state : { status: 'failed', error: messageOf(error) }));
  }
}

function apply(event: ServerEvent): void {
  if (event.type === 'notes') applyNotes(event.changed, event.removed, event.folders);
  if (event.type === 'settings') useVault.setState(({ info }) => ({ settings: event.settings, info: { ...info, name: event.settings.name } }));
  if (event.type === 'run') putRun(event.run);
  if (event.type === 'workspaces') useWorkspaces.setState({ list: event.workspaces });
  if (event.type === 'phone') setPhone(event.phone);
  if (event.type === 'closed') pageIsOver();
}

function handle(event: ServerEvent): void {
  apply(event);
  for (const news of missed) news.push(event);
  for (const listener of listeners) listener(event);
}

/** Loads the vault, then keeps it up to date. Returns a function that stops listening. */
export function connect(): () => void {
  let first = true;
  const tellLooking = (): void => void api.looking(!document.hidden).catch(() => {});
  document.addEventListener('visibilitychange', tellLooking);
  const source = new EventSource(ofWorkspace('/api/events'));
  source.onmessage = (message: MessageEvent<string>) => {
    const event = JSON.parse(message.data) as ServerEvent;
    if (event.type === 'hello') {
      useVault.setState({ online: true });
      // After a break we may have missed something, so load everything again.
      if (!first) void loadVault();
      if (!ON_PHONE) {
        void thenCatchUp(loadRuns);
        void loadWorkspaces();
        void thenCatchUp(loadPhone);
      }
      first = false;
      // The server takes a new page for one that is looked at.
      if (document.hidden) tellLooking();
    }
    handle(event);
  };
  source.onerror = () => {
    useVault.setState({ online: false });
    // It gave up because the server said no. Asking for the notes tells why, such as another workspace being open.
    if (source.readyState === EventSource.CLOSED) void loadVault();
  };
  void loadVault();
  return () => {
    document.removeEventListener('visibilitychange', tellLooking);
    source.close();
  };
}
