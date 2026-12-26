import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import type { NoteMeta, PluginExample, PluginInfo } from '../shared/types.ts';
import { toDay } from '../shared/dates.ts';
import type { Core } from './context.ts';
import { badRequest, conflict, HttpError, notFound } from './http.ts';
import { Consent } from './plugins/consent.ts';
import { readManifest } from './plugins/manifest.ts';
import { PROJECT } from './project.ts';
import { APP_DIR, cleanNotePath } from './vault.ts';
import { watchVault } from './watch.ts';

const EXAMPLES = nodePath.join(PROJECT, 'templates', 'plugins');
const MAX_FILE = 1024 * 1024;
const MAX_DATA = 100 * 1024;

interface Installed {
  info: Omit<PluginInfo, 'enabled' | 'changed'>;
  /** The code that was hashed. Only this is ever handed out, so the file cannot change in between. */
  code: string;
}

const look = (path: string) => fs.lstat(path).catch(() => null);

/** Writes a new file next to the old one and then swaps them. A link in its place is replaced, never followed. */
async function put(file: string, text: string): Promise<void> {
  const temporary = nodePath.join(nodePath.dirname(file), `.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, text, { flag: 'wx' });
    await fs.rename(temporary, file);
  } catch (error) {
    await fs.rm(temporary, { force: true });
    throw error;
  }
}

/**
 * The plugins in the vault's .atlas/plugins folder. It reads them, but never runs them:
 * the page does that, in a sandbox, and only gets the code of plugins that are switched on.
 */
export class PluginHost {
  readonly #core: Core;
  readonly #consent: Consent;
  readonly #folder: string;
  #installed = new Map<string, Installed>();
  #sent = '';
  #turn: Promise<unknown> = Promise.resolve();
  #stop = (): void => {};

  private constructor(core: Core, consent: Consent) {
    this.#core = core;
    this.#consent = consent;
    this.#folder = core.vault.appPath('plugins');
  }

  static async open(core: Core): Promise<PluginHost> {
    const host = new PluginHost(core, await Consent.open(core.vault.root));
    await fs.mkdir(await host.#own('plugins'), { recursive: true });
    await host.rescan();
    host.#stop = watchVault({ root: host.#folder }, () => host.rescan(), core.events);
    return host;
  }

  close(): void {
    this.#stop();
  }

  list(): PluginInfo[] {
    return Array.from(this.#installed.values(), ({ info }) => {
      const given = this.#consent.given(info.id);
      const enabled = !info.problem && given === info.rev;
      return { ...info, enabled, changed: given !== undefined && !enabled };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The folder to put plugins in, and the examples that are not there yet. */
  async setup(): Promise<{ folder: string; examples: PluginExample[] }> {
    const names = await fs.readdir(EXAMPLES).catch(() => []);
    const all = await Promise.all(names.filter((name) => !name.startsWith('.')).map((name) => this.#read(name, EXAMPLES)));
    const examples = all.filter(({ info }) => !info.problem && !this.#installed.has(info.id)).map(({ info: { id, name, description } }) => ({ id, name, description }));
    return { folder: this.#folder, examples };
  }

  /** Changes run one after the other, so two of them can never mix. */
  #next<T>(job: () => Promise<T>): Promise<T> {
    const run = this.#turn.then(job, job);
    this.#turn = run.catch(() => {});
    return run;
  }

  /**
   * A path inside .atlas that is safe to use. The vault can come from somebody else and hold links,
   * and a link on the way could lead Atlas to any file on this computer.
   */
  async #own(...parts: string[]): Promise<string> {
    let full = this.#core.vault.appPath();
    for (const part of parts) {
      full = nodePath.join(full, part);
      if ((await look(full))?.isSymbolicLink()) throw new HttpError(403, 'outside', `"${part}" in ${APP_DIR} is a link. Atlas does not follow links there.`);
    }
    return full;
  }

  rescan(): Promise<void> {
    return this.#next(() => this.#scan());
  }

  async #scan(): Promise<void> {
    const entries = await fs.readdir(this.#folder, { withFileTypes: true }).catch(() => []);
    const found = await Promise.all(entries.filter((entry) => !entry.name.startsWith('.') && !entry.isFile()).map(({ name }) => this.#read(name, this.#folder)));
    this.#installed = new Map(found.map((plugin) => [plugin.info.id, plugin]));
    this.#tell();
  }

  #tell(): void {
    const plugins = this.list();
    const text = JSON.stringify(plugins);
    if (text === this.#sent) return;
    this.#sent = text;
    this.#core.events.send({ type: 'plugins', plugins });
  }

  async #read(id: string, home: string): Promise<Installed> {
    const folder = nodePath.join(home, id);
    const file = async (name: string): Promise<string | null> => {
      const full = nodePath.join(folder, name);
      const stat = await look(full);
      if (!stat) return null;
      if (!stat.isFile()) throw new Error(`${name} must be a real file. It is a link or a folder.`);
      if (stat.size > MAX_FILE) throw new Error(`${name} is larger than 1 MB.`);
      return fs.readFile(full, 'utf8');
    };
    let manifest: string | null = null;
    let code: string | null = null;
    let problem: string | null = null;
    try {
      if (!(await look(folder))?.isDirectory()) throw new Error('Its folder is a link. Put the real folder there instead.');
      manifest = await file('manifest.json');
      code = await file('main.js');
    } catch (error) {
      problem = (error as NodeJS.ErrnoException).code ? 'Its files cannot be read. Check their permissions.' : (error as Error).message;
    }
    const read = readManifest(manifest, id, this.#core.info.version);
    problem ??= read.problem ?? (code === null ? 'There is no main.js in its folder.' : null);
    const rev = createHash('sha256').update(JSON.stringify([manifest, code])).digest('hex');
    return { info: { ...read, id, rev, problem }, code: code ?? '' };
  }

  #find(id: string): Installed {
    const plugin = this.#installed.get(id);
    if (!plugin) throw notFound('That plugin is no longer there.');
    return plugin;
  }

  /** A plugin that is switched on. For everything else the answer is the same as for one that does not exist. */
  #running(id: string): Installed {
    const plugin = this.#installed.get(id);
    if (!plugin || plugin.info.problem || this.#consent.given(id) !== plugin.info.rev) throw notFound('That plugin is not switched on.');
    return plugin;
  }

  /** `rev` names the files the founder was asked about. If they changed since, the yes does not count. */
  switchOn(id: string, rev: string): Promise<PluginInfo[]> {
    return this.#next(async () => {
      await this.#scan();
      const { info } = this.#find(id);
      if (info.problem) throw badRequest(info.problem);
      if (info.rev !== rev) throw conflict('changed', `${info.name} changed just now. Look at it once more, then switch it on.`);
      await this.#consent.give(id, rev);
      this.#tell();
      return this.list();
    });
  }

  switchOff(id: string): Promise<PluginInfo[]> {
    return this.#next(async () => {
      await this.#consent.withdraw(id);
      this.#tell();
      return this.list();
    });
  }

  code(id: string): { code: string; rev: string } {
    const { code, info } = this.#running(id);
    return { code, rev: info.rev };
  }

  /** Copies an example into the vault. It stays off until someone switches it on. */
  addExample(id: string): Promise<PluginInfo[]> {
    return this.#next(async () => {
      const { examples } = await this.setup();
      const target = nodePath.join(this.#folder, id);
      if (!examples.some((example) => example.id === id) || (await look(target))) throw conflict('exists', 'That example is already there.');
      // The folder appears in one step, so nobody sees half of it.
      const half = nodePath.join(this.#folder, `.${randomUUID()}`);
      await fs.cp(nodePath.join(EXAMPLES, id), half, { recursive: true });
      await fs.rename(half, target);
      await this.#scan();
      return this.list();
    });
  }

  /** Moves the folder to the trash and forgets the consent. */
  remove(id: string): Promise<{ ticket: string }> {
    return this.#next(async () => {
      this.#find(id);
      await this.#consent.withdraw(id);
      const ticket = await this.#core.vault.trash(`${APP_DIR}/plugins/${id}`);
      await this.#scan();
      return { ticket };
    });
  }

  restore(ticket: string): Promise<PluginInfo[]> {
    return this.#next(async () => {
      if (!/^\d+-[0-9a-f]{8}$/.test(ticket)) throw badRequest('That plugin cannot be brought back.');
      const folder = await this.#own('trash', ticket);
      const file = await this.#own('trash', ticket, 'from.json');
      const from = await fs.readFile(file, 'utf8').then((text) => (JSON.parse(text) as { path?: unknown } | null)?.path, () => null).catch(() => null);
      const name = typeof from === 'string' && from.startsWith(`${APP_DIR}/plugins/`) ? from.slice(`${APP_DIR}/plugins/`.length) : '';
      if (!name || /[/\\]|^\./.test(name)) throw notFound('That plugin is no longer in the trash.');
      const target = nodePath.join(this.#folder, name);
      if (await look(target)) throw conflict('exists', `There is already a plugin in the folder "${name}".`);
      await fs.rename(await this.#own('trash', ticket, name), target);
      await fs.rm(folder, { recursive: true, force: true });
      await this.#scan();
      return this.list();
    });
  }

  /** Small values a plugin keeps. They live next to its code and travel with the vault. */
  async data(id: string): Promise<Record<string, unknown>> {
    this.#running(id);
    const file = await this.#own('plugins', id, 'data.json');
    if (((await look(file))?.size ?? Infinity) > MAX_DATA) return {};
    try {
      const value: unknown = JSON.parse(await fs.readFile(file, 'utf8'));
      return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  keep(id: string, key: unknown, value: unknown): Promise<void> {
    return this.#next(async () => {
      if (typeof key !== 'string' || !key || key.length > 100) throw badRequest('A key is a text of up to 100 characters.');
      const entries = Object.entries(await this.data(id)).filter(([name]) => name !== key);
      if (value !== undefined) entries.push([key, value]);
      const text = JSON.stringify(Object.fromEntries(entries), null, 2);
      if (Buffer.byteLength(text) > MAX_DATA) throw new HttpError(413, 'too_big', 'A plugin can keep up to 100 KB. Use a note for more.');
      await put(await this.#own('plugins', id, 'data.json'), text);
    });
  }

  /** Saves a note for a plugin. The day's first version of the note is put aside before, so a plugin cannot destroy text. */
  save(id: string, wanted: unknown, content: unknown, rev: unknown): Promise<NoteMeta> {
    return this.#next(async () => {
      const { info } = this.#running(id);
      if (!info.may.includes('write')) throw new HttpError(403, 'not_allowed', `${info.name} may not change notes.`);
      if (typeof content !== 'string' || typeof rev !== 'string') throw badRequest('Send the text and the rev it started from.');
      const { vault, notebook } = this.#core;
      const path = cleanNotePath(wanted);
      if (!notebook.has(path)) throw notFound('There is no such note.');
      const before = await vault.read(path);
      if (before.rev !== rev) throw conflict('changed', 'The note changed after the plugin read it.');
      const copy = await this.#own('before-plugins', toDay(new Date()), ...path.split('/'));
      if (!(await look(copy))) {
        await fs.mkdir(nodePath.dirname(copy), { recursive: true });
        await put(copy, before.content);
      }
      return notebook.save(path, content, rev);
    });
  }
}
