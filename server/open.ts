import os from 'node:os';
import type { VaultInfo, WorkspaceKind } from '../shared/types.ts';
import type { Core, Ctx } from './context.ts';
import { Events } from './events.ts';
import { Notebook } from './notebook.ts';
import { PluginHost } from './plugins.ts';
import { RunQueue } from './runs.ts';
import { SettingsStore } from './settings.ts';
import { SkillLibrary } from './skills.ts';
import { TalkDesk } from './talk/desk.ts';
import { Vault } from './vault.ts';
import { watchVault } from './watch.ts';
import { idOf } from './workspaces/list.ts';

export interface OpenOptions {
  version: string;
  demo?: boolean;
  kind?: WorkspaceKind;
  /** What this computer calls the vault. Without it, the vault says so itself. */
  name?: string;
  /** Its id in the list, when it is there. */
  id?: string;
  /** Folders of the other workspaces. */
  others?: () => string[];
}

export interface OpenVault {
  ctx: Ctx;
  close: () => Promise<void>;
}

/** The folder as people write it. */
export const shownPath = (folder: string): string => folder.replace(os.homedir(), '~');

/** Opens one folder of notes with everything that belongs to it. After `close()` nothing of it is left. */
export async function openVault(folder: string, { version, demo = false, kind = 'business', name, id, others = () => [] }: OpenOptions): Promise<OpenVault> {
  const vault = await Vault.open(folder);
  const settings = await SettingsStore.open(vault, kind, name);
  const notebook = new Notebook(vault, () => settings.value);
  const events = new Events();
  const info: VaultInfo = {
    name: settings.value.name,
    path: shownPath(vault.root),
    version,
    firstRun: false,
    demo,
    workspace: id ?? (demo ? 'demo' : idOf(vault.root)),
    kind,
  };
  const core: Core = { info, vault, settings, notebook, events, others };
  await notebook.rescan();
  // Folders without notes can be a vault somebody emptied on purpose. Nothing at all means set-up never finished.
  info.firstRun = notebook.size === 0 && (settings.fresh || notebook.folders.length === 0);
  notebook.onChange((change) => events.send({ type: 'notes', ...change, folders: notebook.folders }));

  const skills = await SkillLibrary.open(core);
  const runs = await RunQueue.open(core, skills);
  const plugins = await PluginHost.open(core);
  const talk = new TalkDesk(core);
  const stopWatching = watchVault(vault, () => notebook.rescan(), events);

  return {
    ctx: { ...core, skills, runs, plugins, talk },
    close: async () => {
      stopWatching();
      events.close();
      await Promise.all([runs.close(), talk.close()]);
      skills.close();
      plugins.close();
    },
  };
}
