import { Puzzle } from 'lucide-react';
import { create } from 'zustand';
import { oneLine } from '../../../shared/plugins.ts';
import type { PluginInfo } from '../../../shared/types.ts';
import { addCommands } from '../../app/commands.ts';
import { onServerEvent } from '../../app/live.ts';
import { go } from '../../app/router.ts';
import { api, messageOf } from '../../lib/api.ts';
import { keepPageWhile } from '../../lib/letGo.ts';
import { toast } from '../../store/ui.ts';
import { useVault } from '../../store/vault.ts';
import { readBlocks, type Shown } from './blocks.ts';
import { answer, giveTurns, newDesk, type Desk } from './calls.ts';
import { openRoom, type Room } from './room.ts';

export interface PluginPage {
  title: string;
  wide: boolean;
  /** null until the plugin answered for the first time. */
  blocks: Shown[] | null;
}

interface PluginState {
  /** null until the list arrived. */
  plugins: PluginInfo[] | null;
  /** Why the list could not be loaded. */
  error: string | null;
  pages: Record<string, PluginPage>;
  /** What went wrong in this window, by plugin. */
  troubles: Record<string, string>;
}

export const usePlugins = create<PluginState>()(() => ({ plugins: null, error: null, pages: {}, troubles: {} }));

interface Running {
  desk: Desk;
  /** null while the code is on its way. */
  room: Room | null;
  remove: (() => void)[];
  /** The plugin's own number for the function that makes its page. */
  show: number | null;
  /** Someone looks at the page. */
  open: boolean;
  drawing: boolean;
  again: boolean;
}

const running = new Map<string, Running>();
/** When a message about a plugin was last shown, so a broken one cannot fill the screen. */
const told = new Map<string, number>();
/** Plugins that could not go on, with the version that failed. The same files are not tried again and again. */
const failed = new Map<string, string>();

const without = <T>(all: Record<string, T>, id: string): Record<string, T> => Object.fromEntries(Object.entries(all).filter(([key]) => key !== id));
const nameOf = (id: string): string => usePlugins.getState().plugins?.find((plugin) => plugin.id === id)?.name ?? id;

function report(id: string, reason: string): void {
  const text = oneLine(reason, 300) || 'It gave no reason.';
  if (usePlugins.getState().troubles[id] === text) return;
  usePlugins.setState(({ troubles }) => ({ troubles: { ...troubles, [id]: text } }));
  if (Date.now() - (told.get(id) ?? 0) < 10_000) return;
  told.set(id, Date.now());
  toast(`${nameOf(id)} has a problem. ${text}`, { kind: 'error', action: { label: 'Switch it off', run: () => switchOff(id) } });
}

/** Ends a plugin. Its worker takes timers and listeners with it; the rest is taken away here. */
function stop(id: string): void {
  const one = running.get(id);
  if (!one) return;
  running.delete(id);
  one.desk.closed = true;
  one.room?.close();
  for (const remove of one.remove) remove();
  usePlugins.setState(({ pages }) => ({ pages: without(pages, id) }));
}

/** Asks the plugin what is on its page. While it answers, further wishes are put together into one. */
async function draw(id: string): Promise<void> {
  const one = running.get(id);
  if (!one?.open || !one.room || one.show === null) return;
  if (one.drawing) {
    one.again = true;
    return;
  }
  one.drawing = true;
  try {
    const blocks = readBlocks(await one.room.run(one.show, [], true));
    usePlugins.setState(({ pages }) => (pages[id] && !one.desk.closed ? { pages: { ...pages, [id]: { ...pages[id], blocks } } } : {}));
  } catch (error) {
    if (!one.desk.closed) report(id, (error as Error).message);
  }
  one.drawing = false;
  if (one.again) {
    one.again = false;
    await draw(id);
  }
}

/** Runs something of the plugin because the founder chose it, then shows its page again. */
export async function use(id: string, run: number, ...args: unknown[]): Promise<void> {
  const one = running.get(id);
  if (!one?.room) return;
  giveTurns(one.desk);
  try {
    await one.room.run(run, args);
    usePlugins.setState(({ troubles }) => ({ troubles: without(troubles, id) }));
  } catch (error) {
    report(id, (error as Error).message);
  }
  await draw(id);
}

/** Keeps a page up to date while someone looks at it. Returns a function that stops it. */
export function watchPage(id: string): () => void {
  const one = running.get(id);
  if (!one) return () => {};
  one.open = true;
  void draw(id);
  return () => {
    one.open = false;
  };
}

async function begin(info: PluginInfo): Promise<void> {
  const { id } = info;
  const desk = newDesk({
    info,
    addCommand: (title, keys, run) => {
      if (one.remove.length > 30) throw new Error('A plugin can add up to 30 commands.');
      one.remove.push(addCommands([{ id: `plugin:${id}:${one.remove.length}`, title, group: 'Plugins', icon: Puzzle, keys, words: info.name, run: () => use(id, run) }]));
    },
    setPage: (title, wide, show) => {
      if (one.show !== null) throw new Error('A plugin has one page.');
      one.show = show;
      usePlugins.setState(({ pages }) => ({ pages: { ...pages, [id]: { title, wide, blocks: null } } }));
      one.remove.push(addCommands([{ id: `plugin:${id}`, title, group: 'Plugins', icon: Puzzle, words: info.name, run: () => go({ view: 'plugin', id }) }]));
      void draw(id);
    },
    refresh: () => void draw(id),
    switchOff: () => void switchOff(id),
  });
  const one: Running = { desk, room: null, remove: [], show: null, open: false, drawing: false, again: false };
  // Noted before the code arrives, so a second list of plugins does not start it twice.
  running.set(id, one);
  const end = (reason: string): void => {
    failed.set(id, info.rev);
    stop(id);
    report(id, reason);
  };
  try {
    const { code, rev } = await api.pluginCode(id);
    if (desk.closed) return;
    if (rev !== info.rev) return stop(id);
    one.room = openRoom(code, {
      onCall: (name, args) => answer(desk, name, args),
      onTrouble: (reason) => report(id, reason),
      onEnd: end,
    });
  } catch {
    // Switched off or changed in the meantime, or Atlas stopped. The next list of plugins starts it again.
    if (!desk.closed) stop(id);
  }
}

/** Starts and ends plugins until exactly the ones that are switched on run. */
function follow(plugins: PluginInfo[]): void {
  usePlugins.setState(({ troubles }) => {
    const same = (id: string): boolean => plugins.some((plugin) => plugin.id === id && plugin.enabled && plugin.rev === (running.get(id)?.desk.info.rev ?? failed.get(id)));
    return { plugins, error: null, troubles: Object.fromEntries(Object.entries(troubles).filter(([id]) => same(id))) };
  });
  for (const [id, { desk }] of running) {
    if (!plugins.some((plugin) => plugin.id === id && plugin.enabled && plugin.rev === desk.info.rev)) stop(id);
  }
  for (const id of failed.keys()) if (!plugins.some((plugin) => plugin.id === id && plugin.enabled)) failed.delete(id);
  for (const plugin of plugins) if (plugin.enabled && !running.has(plugin.id) && failed.get(plugin.id) !== plugin.rev) void begin(plugin);
}

export async function loadPlugins(): Promise<void> {
  await api.plugins().then(follow, (error: unknown) => usePlugins.setState({ error: messageOf(error) }));
}

/** Only for the consent window: `rev` says which files the founder was asked about. */
export const switchOn = async ({ id, rev }: PluginInfo): Promise<void> => follow(await api.switchPlugin(id, { on: true, rev }));

export async function switchOff(id: string): Promise<void> {
  // Ended here first, so it is over even if Atlas cannot be reached.
  stop(id);
  await api.switchPlugin(id, { on: false }).then(follow, (error: unknown) => toast(messageOf(error), { kind: 'error' }));
}

export const addExample = async (id: string): Promise<void> => follow(await api.addPluginExample(id));

export async function removePlugin({ id, name }: PluginInfo): Promise<void> {
  try {
    const { ticket } = await api.removePlugin(id);
    await loadPlugins();
    toast(`Moved ${name} to the trash.`, {
      action: { label: 'Undo', run: () => api.restorePlugin(ticket).then(follow, (error: unknown) => toast(messageOf(error), { kind: 'error' })) },
    });
  } catch (error) {
    toast(messageOf(error), { kind: 'error' });
  }
}

let started = false;

/** Starts the plugins that are switched on, and follows every change from then on. */
export function startPlugins(): void {
  if (started) return;
  started = true;
  let timer = 0;
  useVault.subscribe((now, before) => {
    if (now.notes === before.notes) return;
    // Many files can change at once, for example when a folder syncs.
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      for (const [id, { desk, room }] of running) {
        if (!desk.info.may.includes('read')) continue;
        room?.tellChanged();
        void draw(id);
      }
    }, 150);
  });
  onServerEvent((event) => {
    if (event.type === 'plugins') follow(event.plugins);
    // After a break the server may be another one, so ask it again.
    if (event.type === 'hello') void loadPlugins();
  });
  // A plugin can be in the middle of something, such as a timer.
  keepPageWhile(() => running.size > 0);
  void loadPlugins();
}
