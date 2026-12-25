import type { PluginInfo } from '../shared/types.ts';
import type { Core } from './context.ts';

/** Reads the plugins in the vault's .atlas/plugins folder. */
export class PluginHost {
  static async open(_core: Core): Promise<PluginHost> {
    return new PluginHost();
  }
  list(): PluginInfo[] {
    return [];
  }
  close(): void {}
}
