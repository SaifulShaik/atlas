import { create } from 'zustand';
import type { NotePath } from '../../shared/types.ts';
import { isSideWindow, windowsApp } from '../lib/macApp.ts';
import { load, store } from '../lib/storage.ts';

export interface Toast {
  id: number;
  message: string;
  kind: 'info' | 'error';
  action?: { label: string; run: () => unknown };
}

export interface ConfirmRequest {
  kind: 'confirm';
  title: string;
  body?: string;
  confirm: string;
  cancel?: string;
  danger?: boolean;
  resolve: (yes: boolean) => void;
}

export interface TextRequest {
  kind: 'text';
  title: string;
  label: string;
  value?: string;
  hint?: string;
  confirm: string;
  /** Returns what is wrong with the text, or null. */
  check?: (value: string) => string | null;
  resolve: (value: string | null) => void;
}

interface UiState {
  sidebarOpen: boolean;
  /** The drawer on small screens. */
  drawerOpen: boolean;
  sidePanelOpen: boolean;
  /** The side panel over the text, on screens too narrow for both. */
  sidePanelOver: boolean;
  /** What the command palette shows first, or null while it is closed. */
  palette: 'all' | 'commands' | null;
  /** The capture window, with text to start from. */
  capture: { text: string; folder?: string } | null;
  /** The "use a skill" window, with what is already known. */
  run: { skillId?: string; notePath?: NotePath; instruction?: string; revises?: string } | null;
  /** The conversation with Atlas is open. A check-in begins with its own questions. */
  talk: boolean | 'morning' | 'evening';
  /** The conversation is shown by the little figure of the Mac app, beside other apps, and not in this window. */
  aside: boolean;
  /** What somebody said together with "Hey Atlas". Null for everything that was opened with a click or a key. */
  called: string | null;
  /** What the Mac just said to somebody who came home. */
  greeted: string | null;
  toasts: Toast[];
  dialog: ConfirmRequest | TextRequest | null;
}

export const useUi = create<UiState>()(() => ({
  sidebarOpen: !isSideWindow && load('sidebar', true),
  drawerOpen: false,
  sidePanelOpen: load('side-panel', true),
  sidePanelOver: false,
  palette: null,
  capture: null,
  run: null,
  talk: false,
  aside: false,
  called: null,
  greeted: null,
  toasts: [],
  dialog: null,
}));

export const toggleSidebar = (): void =>
  useUi.setState(({ sidebarOpen }) => {
    // A window with one view hides its sidebar without a word to the others.
    if (!isSideWindow) store('sidebar', !sidebarOpen);
    return { sidebarOpen: !sidebarOpen };
  });

/** Below this width the side panel slides over the text. */
export const NARROW = '(max-width: 68.75rem)';

export const toggleSidePanel = (): void =>
  useUi.setState(({ sidePanelOpen, sidePanelOver }) => {
    if (matchMedia(NARROW).matches) return { sidePanelOver: !sidePanelOver };
    store('side-panel', !sidePanelOpen);
    return { sidePanelOpen: !sidePanelOpen };
  });

export const openPalette = (palette: 'all' | 'commands' = 'all'): void => useUi.setState({ palette });
export const openCapture = (text = '', folder?: string): void => useUi.setState({ capture: { text, folder } });
/** "Hey Atlas" opens the conversation, with the words that came after it. */
export const callTalk = (called: string): void => useUi.setState({ talk: true, aside: false, called });
export const toggleTalk = (): void => (isSideWindow ? void windowsApp.talk() : useUi.setState(({ talk, aside }) => ({ talk: !talk || aside, aside: false })));
/** Whether the conversation is in this window. */
export const useIsTalking = (): boolean => useUi(({ talk, aside }) => !!talk && !aside);
export const openRun = (run: NonNullable<UiState['run']> = {}): void => useUi.setState({ run });

let nextToast = 1;

/** Shows a short message at the bottom of the window. Messages with an action stay longer. Returns its id. */
export function toast(message: string, options: { kind?: Toast['kind']; action?: Toast['action'] } = {}): number {
  const id = nextToast++;
  const { kind = 'info', action } = options;
  useUi.setState(({ toasts }) => ({ toasts: [...toasts.slice(-2), { id, message, kind, action }] }));
  return id;
}

export const dismissToast = (id: number): void => useUi.setState(({ toasts }) => ({ toasts: toasts.filter((item) => item.id !== id) }));

/** Asks a yes or no question. Resolves to false when it is closed. */
export const confirm = (request: Omit<ConfirmRequest, 'kind' | 'resolve'>): Promise<boolean> =>
  new Promise((resolve) => useUi.setState({ dialog: { ...request, kind: 'confirm', resolve } }));

/** Asks for one line of text. Resolves to null when it is closed. */
export const askText = (request: Omit<TextRequest, 'kind' | 'resolve'>): Promise<string | null> =>
  new Promise((resolve) => useUi.setState({ dialog: { ...request, kind: 'text', resolve } }));
