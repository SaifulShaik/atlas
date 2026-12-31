import {
  AudioLines,
  Brain,
  CalendarDays,
  CalendarRange,
  Dumbbell,
  FilePlus2,
  Hammer,
  Inbox,
  ListChecks,
  ListTodo,
  type LucideIcon,
  MessageCircleQuestionMark,
  MoonStar,
  Network,
  PanelLeft,
  PanelRight,
  Repeat,
  Search,
  Settings2,
  SquarePen,
  Stamp,
  SunMedium,
  Sunrise,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import { useEffect } from 'react';
import { create } from 'zustand';
import { APPLE, isWriting, matchesKeys } from '../lib/keys.ts';
import { ON_PHONE, ONLY_ON_COMPUTER } from '../lib/phone.ts';
import { createNote, openDaily, updateSettings } from '../store/actions.ts';
import { openCapture, openPalette, toggleSidebar, toggleSidePanel, toggleTalk, useUi } from '../store/ui.ts';
import { useVault } from '../store/vault.ts';
import { go } from './router.ts';

export interface Command {
  id: string;
  /** An action people recognise: "Create a note", "Open the inbox". */
  title: string;
  group: 'Go to' | 'Note' | 'Do' | 'Look' | 'Plugins';
  icon?: LucideIcon;
  /** Shortcut such as "mod+k". On a Mac, "alt+…" is ignored while typing, because it types letters such as "∂". */
  keys?: string;
  /** Other shortcuts that do the same, for people who know them from another app. */
  alsoKeys?: string[];
  /** More words people may search for. */
  words?: string;
  /** Hides the command when it makes no sense right now. */
  when?: () => boolean;
  run: () => unknown;
}

const resolvedTheme = (): string => document.documentElement.dataset.theme ?? 'dark';

const base: Command[] = [
  { id: 'find', title: 'Find a note or command', group: 'Do', icon: Search, keys: 'mod+k', alsoKeys: ['mod+o'], run: () => openPalette('all') },
  { id: 'commands', title: 'Show all commands', group: 'Do', icon: Search, keys: 'mod+shift+p', alsoKeys: ['mod+p'], run: () => openPalette('commands') },
  { id: 'capture', title: 'Capture a thought', group: 'Do', icon: SquarePen, keys: 'mod+j', words: 'quick add inbox jot', run: () => openCapture() },
  { id: 'talk', title: 'Talk to Atlas', group: 'Do', icon: AudioLines, keys: 'mod+.', words: 'assistant speak voice say jarvis ask chat', run: toggleTalk },
  { id: 'new-note', title: 'Create a note', group: 'Note', icon: FilePlus2, keys: 'alt+n', words: 'new', run: () => createNote(useVault.getState().settings.folders.inbox) },
  { id: 'daily', title: "Open today's note", group: 'Note', icon: CalendarDays, keys: 'alt+d', words: 'daily journal', run: () => openDaily() },
  { id: 'go-brain', title: 'Brain', group: 'Go to', icon: Brain, keys: 'alt+1', words: 'graph map home', run: () => go({ view: 'brain' }) },
  { id: 'go-company', title: 'Company', group: 'Go to', icon: Network, keys: 'alt+2', words: 'areas overview dashboard', run: () => go({ view: 'company' }) },
  { id: 'go-today', title: 'Today', group: 'Go to', icon: ListTodo, keys: 'alt+3', words: 'tasks due agenda', run: () => go({ view: 'today' }) },
  { id: 'go-start', title: 'Your day', group: 'Go to', icon: Sunrise, words: 'start dashboard morning briefing glance', run: () => go({ view: 'start' }) },
  { id: 'go-calendar', title: 'Calendar', group: 'Go to', icon: CalendarRange, keys: 'alt+0', words: 'schedule week day month events meetings', run: () => go({ view: 'calendar' }) },
  { id: 'go-routine', title: 'Your routine', group: 'Go to', icon: ListChecks, words: 'habits steps schedule every day', run: () => go({ view: 'calendar', mode: 'routine' }) },
  { id: 'go-tidy', title: 'Tidy up', group: 'Go to', icon: Inbox, keys: 'alt+4', words: 'inbox sort triage clean', run: () => go({ view: 'tidy' }) },
  { id: 'go-ask', title: 'Ask Atlas', group: 'Go to', icon: MessageCircleQuestionMark, keys: 'alt+9', words: 'ai assistant claude question plan marketing week month fill in', run: () => go({ view: 'ask' }) },
  { id: 'go-skills', title: 'Skills', group: 'Go to', icon: Hammer, keys: 'alt+5', words: 'claude playbooks', run: () => go({ view: 'skills' }) },
  { id: 'go-review', title: 'Waiting for you', group: 'Go to', icon: Stamp, keys: 'alt+6', words: 'approve drafts review', run: () => go({ view: 'review' }) },
  { id: 'go-defects', title: 'Defects', group: 'Go to', icon: TriangleAlert, keys: 'alt+7', words: 'issues problems bugs broken wrong fix', run: () => go({ view: 'defects' }) },
  { id: 'go-subscriptions', title: 'Subscriptions', group: 'Go to', icon: Repeat, keys: 'alt+8', words: 'payments bills costs renewals trials money', run: () => go({ view: 'subscriptions' }) },
  { id: 'go-money', title: 'Money', group: 'Go to', icon: Wallet, words: 'expenses spending costs budget', run: () => go({ view: 'money' }) },
  { id: 'go-fitness', title: 'Fitness', group: 'Go to', icon: Dumbbell, words: 'workout training gym meals food plan', run: () => go({ view: 'fitness' }) },
  { id: 'go-search', title: 'Search in all notes', group: 'Go to', icon: Search, keys: 'mod+shift+f', words: 'full text', run: () => go({ view: 'search' }) },
  { id: 'go-settings', title: 'Settings', group: 'Go to', icon: Settings2, keys: 'mod+,', words: 'preferences options', run: () => go({ view: 'settings' }) },
  { id: 'sidebar', title: 'Show or hide the sidebar', group: 'Look', icon: PanelLeft, keys: 'mod+\\', run: toggleSidebar },
  { id: 'side-panel', title: 'Show or hide the side panel', group: 'Look', icon: PanelRight, keys: 'mod+shift+\\', run: toggleSidePanel },
  { id: 'theme-light', title: 'Use the light theme', group: 'Look', icon: SunMedium, when: () => resolvedTheme() === 'dark', run: () => updateSettings({ theme: 'light' }) },
  { id: 'theme-dark', title: 'Use the dark theme', group: 'Look', icon: MoonStar, when: () => resolvedTheme() === 'light', run: () => updateSettings({ theme: 'dark' }) },
];

const useCommandStore = create<{ commands: Command[] }>()(() => ({ commands: ON_PHONE ? base.filter(({ id }) => id !== 'talk' && !ONLY_ON_COMPUTER.has(id.replace('go-', '')) && !id.startsWith('theme-')) : base }));

/** Adds commands to the palette and their shortcuts. Returns a function that removes them. */
export function addCommands(commands: Command[]): () => void {
  useCommandStore.setState((state) => ({ commands: [...state.commands.filter((old) => !commands.some((c) => c.id === old.id)), ...commands] }));
  return () => useCommandStore.setState((state) => ({ commands: state.commands.filter((command) => !commands.includes(command)) }));
}

/** Adds commands while a component is on screen. Keep the array stable with useMemo. */
export const useCommandsHere = (commands: Command[]): void => useEffect(() => addCommands(commands), [commands]);

export const useCommands = (): Command[] => useCommandStore((state) => state.commands);
export const allCommands = (): Command[] => useCommandStore.getState().commands.filter((command) => command.when?.() ?? true);
export const commandKeys = (id: string): string | undefined => useCommandStore.getState().commands.find((command) => command.id === id)?.keys;

/** Listens for shortcuts everywhere in the app. One that comes while the notes still load waits for them. */
export function listenForKeys(): () => void {
  let early: Command | null = null;
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.isComposing || useUi.getState().dialog) return;
    const writing = isWriting(event.target);
    for (const command of allCommands()) {
      const keys = [command.keys, ...(command.alsoKeys ?? [])].find((wanted) => wanted && matchesKeys(event, wanted));
      if (!keys || (APPLE && writing && keys.startsWith('alt+'))) continue;
      event.preventDefault();
      if (useVault.getState().status === 'ready') void command.run();
      else early = command;
      return;
    }
  };
  const stop = useVault.subscribe(({ status, info }) => {
    if (!early || status !== 'ready') return;
    const command = early;
    early = null;
    // A new workspace starts with the welcome screen, which has no shortcuts.
    if (!info.firstRun) void command.run();
  });
  addEventListener('keydown', onKeyDown);
  return () => {
    stop();
    removeEventListener('keydown', onKeyDown);
  };
}
