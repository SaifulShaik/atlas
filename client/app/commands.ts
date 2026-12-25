import {
  Brain,
  CalendarDays,
  FilePlus2,
  Hammer,
  Inbox,
  ListTodo,
  MoonStar,
  Network,
  PanelLeft,
  PanelRight,
  Search,
  Settings2,
  Stamp,
  SunMedium,
  SquarePen,
  type LucideIcon,
} from 'lucide-react';
import { useEffect } from 'react';
import { create } from 'zustand';
import { isTyping, matchesKeys } from '../lib/keys.ts';
import { createNote, openDaily, updateSettings } from '../store/actions.ts';
import { openCapture, openPalette, toggleSidebar, toggleSidePanel, useUi } from '../store/ui.ts';
import { useVault } from '../store/vault.ts';
import { go } from './router.ts';

export interface Command {
  id: string;
  /** An action people recognise: "Create a note", "Open the inbox". */
  title: string;
  group: 'Go to' | 'Note' | 'Do' | 'Look' | 'Plugins';
  icon?: LucideIcon;
  /** Shortcut such as "mod+k". "alt+…" shortcuts are ignored while typing. */
  keys?: string;
  /** More words people may search for. */
  words?: string;
  /** Hides the command when it makes no sense right now. */
  when?: () => boolean;
  run: () => unknown;
}

const resolvedTheme = (): string => document.documentElement.dataset.theme ?? 'dark';

const base: Command[] = [
  { id: 'find', title: 'Find a note or command', group: 'Do', icon: Search, keys: 'mod+k', run: () => openPalette('all') },
  { id: 'commands', title: 'Show all commands', group: 'Do', icon: Search, keys: 'mod+shift+p', run: () => openPalette('commands') },
  { id: 'capture', title: 'Capture a thought', group: 'Do', icon: SquarePen, keys: 'mod+j', words: 'quick add inbox jot', run: () => openCapture() },
  { id: 'new-note', title: 'Create a note', group: 'Note', icon: FilePlus2, keys: 'alt+n', words: 'new', run: () => createNote(useVault.getState().settings.folders.inbox) },
  { id: 'daily', title: "Open today's note", group: 'Note', icon: CalendarDays, keys: 'alt+d', words: 'daily journal', run: () => openDaily() },
  { id: 'go-brain', title: 'Brain', group: 'Go to', icon: Brain, keys: 'alt+1', words: 'graph map home', run: () => go({ view: 'brain' }) },
  { id: 'go-company', title: 'Company', group: 'Go to', icon: Network, keys: 'alt+2', words: 'areas overview dashboard', run: () => go({ view: 'company' }) },
  { id: 'go-today', title: 'Today', group: 'Go to', icon: ListTodo, keys: 'alt+3', words: 'tasks due agenda', run: () => go({ view: 'today' }) },
  { id: 'go-tidy', title: 'Tidy up', group: 'Go to', icon: Inbox, keys: 'alt+4', words: 'inbox sort triage clean', run: () => go({ view: 'tidy' }) },
  { id: 'go-skills', title: 'Skills', group: 'Go to', icon: Hammer, keys: 'alt+5', words: 'claude playbooks', run: () => go({ view: 'skills' }) },
  { id: 'go-review', title: 'Waiting for you', group: 'Go to', icon: Stamp, keys: 'alt+6', words: 'approve drafts review', run: () => go({ view: 'review' }) },
  { id: 'go-search', title: 'Search in all notes', group: 'Go to', icon: Search, keys: 'mod+shift+f', words: 'full text', run: () => go({ view: 'search' }) },
  { id: 'go-settings', title: 'Settings', group: 'Go to', icon: Settings2, keys: 'mod+,', words: 'preferences options', run: () => go({ view: 'settings' }) },
  { id: 'sidebar', title: 'Show or hide the sidebar', group: 'Look', icon: PanelLeft, keys: 'mod+\\', run: toggleSidebar },
  { id: 'side-panel', title: 'Show or hide the side panel', group: 'Look', icon: PanelRight, keys: 'mod+shift+\\', run: toggleSidePanel },
  { id: 'theme-light', title: 'Use the light theme', group: 'Look', icon: SunMedium, when: () => resolvedTheme() === 'dark', run: () => updateSettings({ theme: 'light' }) },
  { id: 'theme-dark', title: 'Use the dark theme', group: 'Look', icon: MoonStar, when: () => resolvedTheme() === 'light', run: () => updateSettings({ theme: 'dark' }) },
];

const useCommandStore = create<{ commands: Command[] }>()(() => ({ commands: base }));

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

/** Listens for shortcuts everywhere in the app. */
export function listenForKeys(): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.isComposing || useUi.getState().dialog) return;
    const typing = isTyping(event.target);
    for (const command of allCommands()) {
      if (!command.keys || !matchesKeys(event, command.keys)) continue;
      if (typing && command.keys.startsWith('alt+')) continue;
      event.preventDefault();
      void command.run();
      return;
    }
  };
  addEventListener('keydown', onKeyDown);
  return () => removeEventListener('keydown', onKeyDown);
}
