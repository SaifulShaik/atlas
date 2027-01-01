import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { profileFolder } from '../shared/talk/chrome.ts';
import type { Area, ChromeProfile, MailAccount, Settings, WorkspaceKind } from '../shared/types.ts';
import { DEFAULT_AREAS, MAX_AREAS, REGIONS, guessAreas, slug, startAreas } from '../shared/areas.ts';
import type { Setup } from '../shared/talk/fast.ts';
import { FEEDS, type City } from '../shared/outside.ts';
import { topFolder } from '../shared/paths.ts';
import { REMIND_DAYS } from '../shared/subscriptions.ts';
import { badRequest } from './http.ts';
import type { Vault } from './vault.ts';

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  name: 'My startup',
  theme: 'dark',
  areas: DEFAULT_AREAS,
  folders: { inbox: 'Inbox', daily: 'Daily', templates: 'Templates', files: 'Files' },
  brain: { spin: true, labels: 'few', showSkills: true, showDefects: true },
  editor: { spellcheck: true, wide: false },
  reminders: { days: REMIND_DAYS },
  remoteImages: false,
  skills: { model: '', starred: [], areas: {} },
  talk: { model: 'haiku', morning: null, evening: null, setups: [], accounts: [], chrome: [], city: null, news: [] },
};

type Loose = Record<string, unknown>;
const object = (value: unknown): Loose => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Loose) : {});
const text = (value: unknown, fallback: string, max = 200): string =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback;
const flag = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);
const pick = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;
const days = (value: unknown, fallback: number): number => (Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 90 ? Number(value) : fallback);
const model = (value: unknown, fallback: string): string => (typeof value === 'string' && /^[\w.:[\]-]{0,80}$/.test(value) ? value : fallback);
/** A time of the day such as "07:30". Null switches it off, anything else changes nothing. */
const time = (value: unknown, fallback: string | null): string | null => (value === null || (typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) ? value : fallback);
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === 'string'))].slice(0, 2000) : [];
const folder = (value: unknown, fallback: string): string => {
  const name = text(value, fallback, 120);
  return /[/\\]|^\./.test(name) ? fallback : name;
};

/** Accepts settings from disk or from the browser, however old or broken, and returns valid ones. */
export function readSettings(input: unknown, base: Settings = DEFAULT_SETTINGS): Settings {
  const from = object(input);
  const folders = object(from.folders);
  const brain = object(from.brain);
  const editor = object(from.editor);
  const reminders = object(from.reminders);
  const skills = object(from.skills);
  const talk = object(from.talk);
  return {
    version: 1,
    name: text(from.name, base.name, 60),
    theme: pick(from.theme, ['dark', 'light', 'system'], base.theme),
    areas: readAreas(from.areas) ?? base.areas,
    folders: {
      inbox: folder(folders.inbox, base.folders.inbox),
      daily: folder(folders.daily, base.folders.daily),
      templates: folder(folders.templates, base.folders.templates),
      files: folder(folders.files, base.folders.files),
    },
    brain: {
      spin: flag(brain.spin, base.brain.spin),
      labels: pick(brain.labels, ['none', 'few', 'all'], base.brain.labels),
      showSkills: flag(brain.showSkills, base.brain.showSkills),
      showDefects: flag(brain.showDefects, base.brain.showDefects),
    },
    editor: {
      spellcheck: flag(editor.spellcheck, base.editor.spellcheck),
      wide: flag(editor.wide, base.editor.wide),
    },
    reminders: { days: days(reminders.days, base.reminders.days) },
    remoteImages: flag(from.remoteImages, base.remoteImages),
    skills: {
      model: model(skills.model, base.skills.model),
      starred: 'starred' in skills ? strings(skills.starred) : base.skills.starred,
      areas:
        'areas' in skills
          ? Object.fromEntries(Object.entries(object(skills.areas)).filter((pair): pair is [string, string] => typeof pair[1] === 'string'))
          : base.skills.areas,
    },
    talk: {
      model: model(talk.model, base.talk.model),
      morning: time(talk.morning, base.talk.morning),
      evening: time(talk.evening, base.talk.evening),
      setups: readSetups(talk.setups) ?? base.talk.setups,
      accounts: readAccounts(talk.accounts) ?? base.talk.accounts,
      chrome: readProfiles(talk.chrome) ?? base.talk.chrome,
      city: talk.city === null ? null : (readPlace(talk.city) ?? base.talk.city),
      news: Array.isArray(talk.news) ? FEEDS.flatMap(({ id }) => ((talk.news as unknown[]).includes(id) ? id : [])) : base.talk.news,
    },
  };
}

function readPlace(input: unknown): City | null {
  const from = object(input);
  const [name, country, lat, lon] = [text(from.name, '', 60), text(from.country, '', 2), Number(from.lat), Number(from.lon)];
  return name && typeof from.lat === 'number' && typeof from.lon === 'number' && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { name, country, lat, lon } : null;
}

function readAccounts(input: unknown): MailAccount[] | null {
  if (!Array.isArray(input)) return null;
  const accounts = new Map<string, MailAccount>();
  for (const item of input.slice(0, 10)) {
    const from = object(item);
    const [name, address] = [text(from.name, '', 30).replace(/\s+/g, ' ').toLowerCase(), text(from.address, '', 120)];
    if (name && /^[^\s@/?#]+@[^\s@/?#]+\.[^\s@/?#]+$/.test(address)) accounts.set(name, { name, address, at: pick(from.at, ['gmail', 'outlook'], 'gmail') });
  }
  return [...accounts.values()];
}

function readProfiles(input: unknown): ChromeProfile[] | null {
  if (!Array.isArray(input)) return null;
  const profiles = new Map<string, ChromeProfile>();
  for (const item of input.slice(0, 10)) {
    const from = object(item);
    const [name, folder] = [text(from.name, '', 30).replace(/\s+/g, ' ').toLowerCase(), profileFolder(text(from.folder, '', 40))];
    if (name && folder) profiles.set(name, { name, folder });
  }
  return [...profiles.values()];
}

const MAX_SETUPS = 30;
/** Only words. What they may open is decided each time they are said. */
function readSetups(input: unknown): Setup[] | null {
  if (!Array.isArray(input)) return null;
  const setups = new Map<string, Setup>();
  for (const item of input) {
    const from = object(item);
    const [name, say] = [text(from.name, '', 40).replace(/\s+/g, ' ').toLowerCase(), text(from.say, '').replace(/\s+/g, ' ')];
    if (name && say) setups.set(name, { name, say });
  }
  return [...setups.values()].slice(-MAX_SETUPS);
}

function readAreas(input: unknown): Area[] | null {
  if (!Array.isArray(input) || !input.length) return null;
  const areas: Area[] = [];
  for (const item of input.slice(0, MAX_AREAS)) {
    const from = object(item);
    const name = text(from.name, '', 40);
    if (!name) continue;
    const area: Area = {
      id: text(from.id, slug(name), 60),
      name,
      folder: folder(from.folder, name),
      region: pick(from.region, REGIONS, REGIONS[areas.length]!),
      hue: Number.isInteger(from.hue) && Number(from.hue) >= 0 && Number(from.hue) < 8 ? Number(from.hue) : areas.length,
      purpose: typeof from.purpose === 'string' ? from.purpose.trim().slice(0, 240) : '',
    };
    const clash = areas.some((other) => other.id === area.id || other.folder.toLowerCase() === area.folder.toLowerCase());
    if (clash) continue;
    // Two areas cannot share a lobe or a colour: hand out the next free one.
    if (areas.some((other) => other.region === area.region)) area.region = REGIONS.find((r) => !areas.some((o) => o.region === r))!;
    if (areas.some((other) => other.hue === area.hue)) area.hue = REGIONS.findIndex((_, hue) => !areas.some((o) => o.hue === hue));
    areas.push(area);
  }
  return areas.length ? areas : null;
}

export class SettingsStore {
  value: Settings;
  /** True when this vault had no settings yet. */
  readonly fresh: boolean;
  readonly #file: string;

  private constructor(file: string, value: Settings, fresh: boolean) {
    this.#file = file;
    this.value = value;
    this.fresh = fresh;
  }

  /**
   * A new vault starts with the areas of its kind. `name` is what this computer calls the vault.
   * It wins over the saved one, but opening a vault that has settings never writes to it.
   */
  static async open(vault: Vault, kind: WorkspaceKind = 'business', name?: string): Promise<SettingsStore> {
    const file = vault.appPath('settings.json');
    const saved = await fs.readFile(file, 'utf8').catch(() => null);
    if (saved !== null) {
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(saved);
      } catch {
        // Keep the unreadable file so nothing is lost, then start from the defaults.
        await fs.copyFile(file, `${file}.broken`).catch(() => {});
      }
      return new SettingsStore(file, readSettings(name ? { ...object(parsed), name } : parsed), false);
    }
    const counts = new Map<string, number>();
    for (const { path } of (await vault.scan()).notes) {
      const top = topFolder(path);
      counts.set(top, (counts.get(top) ?? 0) + 1);
    }
    const value = { ...DEFAULT_SETTINGS, name: text(name, DEFAULT_SETTINGS.name, 60), areas: guessAreas(counts, DEFAULT_SETTINGS.folders, startAreas(kind)) };
    const store = new SettingsStore(file, value, true);
    await store.#write();
    return store;
  }

  async update(change: unknown): Promise<Settings> {
    if (!change || typeof change !== 'object') throw badRequest('Send the settings to change.');
    this.value = readSettings(change, this.value);
    await this.#write();
    return this.value;
  }

  async #write(): Promise<void> {
    const temporary = `${this.#file}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, `${JSON.stringify(this.value, null, 2)}\n`, { flag: 'wx' });
      await fs.rename(temporary, this.#file);
    } catch (error) {
      await fs.rm(temporary, { force: true });
      throw error;
    }
  }
}
