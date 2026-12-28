import type { VaultInfo } from '../shared/types.ts';
import type { Events } from './events.ts';
import type { Notebook } from './notebook.ts';
import type { PluginHost } from './plugins.ts';
import type { RunQueue } from './runs.ts';
import type { SettingsStore } from './settings.ts';
import type { SkillLibrary } from './skills.ts';
import type { TalkDesk } from './talk/desk.ts';
import type { Vault } from './vault.ts';

/** What every service can use. */
export interface Core {
  info: VaultInfo;
  vault: Vault;
  settings: SettingsStore;
  notebook: Notebook;
  events: Events;
  /** Folders of the workspaces that are not open. Nothing here may reach into them. */
  others: () => string[];
}

/** What every route can use. */
export interface Ctx extends Core {
  skills: SkillLibrary;
  runs: RunQueue;
  plugins: PluginHost;
  talk: TalkDesk;
}
