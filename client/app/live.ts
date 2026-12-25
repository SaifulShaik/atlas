import type { ServerEvent } from '../../shared/types.ts';
import { api, messageOf } from '../lib/api.ts';
import { loadRuns, putRun } from '../store/runs.ts';
import { applyNotes, useVault } from '../store/vault.ts';
import { followTabs, useTabs } from '../store/tabs.ts';

/** Other parts of the app can listen to server events too. */
const listeners = new Set<(event: ServerEvent) => void>();

export function onServerEvent(listener: (event: ServerEvent) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function loadVault(): Promise<void> {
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

function handle(event: ServerEvent): void {
  if (event.type === 'notes') applyNotes(event.changed, event.removed, event.folders);
  if (event.type === 'settings') useVault.setState(({ info }) => ({ settings: event.settings, info: { ...info, name: event.settings.name } }));
  if (event.type === 'run') putRun(event.run);
  for (const listener of listeners) listener(event);
}

/** Loads the vault, then keeps it up to date. Returns a function that stops listening. */
export function connect(): () => void {
  let first = true;
  const source = new EventSource('/api/events');
  source.onmessage = (message: MessageEvent<string>) => {
    const event = JSON.parse(message.data) as ServerEvent;
    if (event.type === 'hello') {
      useVault.setState({ online: true });
      // After a break we may have missed something, so load everything again.
      if (!first) void loadVault();
      void loadRuns();
      first = false;
    }
    handle(event);
  };
  source.onerror = () => useVault.setState({ online: false });
  void loadVault();
  return () => source.close();
}
