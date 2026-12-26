import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';

/** The folder for what belongs to this computer and not to the notes. ATLAS_CONFIG points Atlas to another one. */
export const configDir = (): string =>
  process.env.ATLAS_CONFIG || nodePath.join(process.env.XDG_CONFIG_HOME || (process.platform === 'win32' && process.env.APPDATA) || nodePath.join(os.homedir(), '.config'), 'atlas');

/** Writes a file only this account can read, in one step, so a crash never leaves half of it. */
export async function putPrivate(file: string, value: unknown): Promise<void> {
  await fs.mkdir(nodePath.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await fs.rename(temporary, file);
  } catch (error) {
    await fs.rm(temporary, { force: true });
    throw error;
  }
}
