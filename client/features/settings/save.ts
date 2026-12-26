import { api, messageOf, type SettingsPatch } from '../../lib/api.ts';
import { useVault } from '../../store/vault.ts';

/** Saves settings. Returns what went wrong, to show next to the field, or null. */
export async function save(patch: SettingsPatch): Promise<string | null> {
  try {
    const settings = await api.saveSettings(patch);
    useVault.setState(({ info }) => ({ settings, info: { ...info, name: settings.name } }));
    return null;
  } catch (error) {
    return messageOf(error);
  }
}
