import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';

/** The folder for what belongs to this computer and not to the notes. ATLAS_CONFIG points Atlas to another one. */
const configDir = (): string =>
  process.env.ATLAS_CONFIG || nodePath.join(process.env.XDG_CONFIG_HOME || (process.platform === 'win32' && process.env.APPDATA) || nodePath.join(os.homedir(), '.config'), 'atlas');

/**
 * Remembers which plugins the founder switched on, and the exact files that yes was for.
 *
 * It lives outside the vault, because a vault can come from somebody else and must not bring its own yes.
 * Each vault has its own small file. Whatever cannot be read or does not match counts as a no.
 */
export class Consent {
  readonly #vault: string;
  readonly #file: string;
  #given = new Map<string, string>();

  private constructor(vault: string) {
    this.#vault = vault;
    this.#file = nodePath.join(configDir(), 'plugins', `${createHash('sha256').update(vault).digest('hex').slice(0, 32)}.json`);
  }

  static async open(vault: string): Promise<Consent> {
    const consent = new Consent(vault);
    try {
      const saved = JSON.parse(await fs.readFile(consent.#file, 'utf8')) as { vault?: unknown; on?: Record<string, unknown> };
      if (saved.vault === vault) consent.#given = new Map(Object.entries(saved.on ?? {}).filter((pair): pair is [string, string] => typeof pair[1] === 'string'));
    } catch {
      // No file yet, or a broken one: nothing is switched on.
    }
    return consent;
  }

  /** The hash of the files the founder said yes to. */
  given(id: string): string | undefined {
    return this.#given.get(id);
  }

  async give(id: string, rev: string): Promise<void> {
    await this.#write(new Map(this.#given).set(id, rev));
  }

  async withdraw(id: string): Promise<void> {
    const next = new Map(this.#given);
    if (next.delete(id)) await this.#write(next);
  }

  async #write(next: Map<string, string>): Promise<void> {
    await fs.mkdir(nodePath.dirname(this.#file), { recursive: true, mode: 0o700 });
    const temporary = `${this.#file}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, `${JSON.stringify({ vault: this.#vault, on: Object.fromEntries(next) }, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
      await fs.rename(temporary, this.#file);
    } catch (error) {
      await fs.rm(temporary, { force: true });
      throw error;
    }
    this.#given = next;
  }
}
