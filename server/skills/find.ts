import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import type { SkillMeta } from '../../shared/types.ts';
import { splitFrontMatter } from '../../shared/parse.ts';

export type SkillInfo = Omit<SkillMeta, 'area'>;

/** Where a skill lives on this computer. */
export interface SkillPlace {
  id: string;
  folder: string;
  source: SkillMeta['source'];
  plugin: string | null;
}

const FILE = 'SKILL.md';
const MAX_SKILL = 1024 * 1024;
const MAX_FILES = 500;
const SCRIPT = /\.(?:py|sh|bash|zsh|[cm]?js|ts|rb|pl|php|ps1|bat|cmd)$/i;

/** The folder of Claude Code, with its skills and plugins. ATLAS_CLAUDE_DIR points Atlas to another one. */
export const claudeDir = (): string => process.env.ATLAS_CLAUDE_DIR || process.env.CLAUDE_CONFIG_DIR || nodePath.join(os.homedir(), '.claude');

const readJson = async (file: string): Promise<Record<string, unknown>> => {
  try {
    const value: unknown = JSON.parse(await fs.readFile(file, 'utf8'));
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  } catch {
    // Missing or unreadable means there is nothing to find there.
    return {};
  }
};

const names = async (folder: string): Promise<string[]> => (await fs.readdir(folder).catch(() => [])).filter((name) => !name.startsWith('.')).sort();

const isSkillFolder = (folder: string): Promise<boolean> => fs.stat(nodePath.join(folder, FILE)).then((stat) => stat.isFile(), () => false);

/** Real path of a file or folder, or null when it is missing or a link leads out of `root`. */
async function inside(root: string, path: string): Promise<string | null> {
  try {
    const [top, real] = await Promise.all([fs.realpath(root), fs.realpath(path)]);
    return real === top || real.startsWith(top + nodePath.sep) ? real : null;
  } catch {
    return null;
  }
}

/** Skills of one plugin: its `skills` folder and the places its manifest names. */
async function pluginPlaces(plugin: string, root: string): Promise<SkillPlace[]> {
  const manifest = await readJson(nodePath.join(root, '.claude-plugin/plugin.json'));
  const named = [manifest.skills].flat().filter((path) => typeof path === 'string');
  const folders = new Set<string>();
  for (const path of ['skills', ...named]) {
    const folder = await inside(root, nodePath.join(root, path));
    if (!folder) continue;
    if (await isSkillFolder(folder)) folders.add(folder);
    else for (const name of await names(folder)) if (await isSkillFolder(nodePath.join(folder, name))) folders.add(nodePath.join(folder, name));
  }
  const top = await fs.realpath(root).catch(() => root);
  return [...folders].map((folder) => ({ id: `${plugin}:${folder === top ? plugin : nodePath.basename(folder)}`, folder, source: 'plugin', plugin }));
}

/** Plugins that are installed and switched on in Claude Code. */
async function activePlugins(home: string): Promise<{ name: string; root: string }[]> {
  const [installed, settings] = await Promise.all([readJson(nodePath.join(home, 'plugins/installed_plugins.json')), readJson(nodePath.join(home, 'settings.json'))]);
  const enabled = (settings.enabledPlugins ?? {}) as Record<string, unknown>;
  return Object.entries((installed.plugins ?? {}) as Record<string, unknown>).flatMap(([key, installs]) => {
    const [first] = [installs].flat() as { installPath?: unknown }[];
    return enabled[key] === true && typeof first?.installPath === 'string' ? [{ name: key.replace(/@[^@]*$/, ''), root: first.installPath }] : [];
  });
}

/** Every skill folder Claude Code would offer, personal ones first. The same id is listed once. */
export async function findSkills(home: string, vaultRoot: string): Promise<SkillPlace[]> {
  const personal = nodePath.join(home, 'skills');
  const own = nodePath.join(vaultRoot, '.claude/skills');
  const plain = (folder: string, source: SkillPlace['source']) => (id: string): SkillPlace => ({ id, folder: nodePath.join(folder, id), source, plugin: null });
  const [mine, vault, plugins] = await Promise.all([
    names(personal).then((ids) => ids.map(plain(personal, 'personal'))),
    // A vault can come from somebody else, so its links may not lead out of it.
    names(own).then(async (ids) => (await Promise.all(ids.map(async (id) => ((await inside(vaultRoot, nodePath.join(own, id, FILE))) ? [plain(own, 'vault')(id)] : [])))).flat()),
    activePlugins(home).then((active) => Promise.all(active.map(({ name, root }) => pluginPlaces(name, root)))),
  ]);
  const places = new Map<string, SkillPlace>();
  for (const place of [...mine, ...vault, ...plugins.flat()]) if (!places.has(place.id)) places.set(place.id, place);
  return [...places.values()];
}

/** The value of one property when the front matter as a whole cannot be read, for example because of a stray colon. */
function rescue(source: string, name: string): string {
  const head = /^---[ \t]*\r?\n([\s\S]*?)^---/m.exec(source)?.[1] ?? '';
  const value = new RegExp(`^${name}:[ \\t]*([\\s\\S]*?)(?=^[\\w-]+:|(?![\\s\\S]))`, 'm').exec(head)?.[1] ?? '';
  return value.replace(/^[|>][+-]?\s/, '').replace(/^(['"])([\s\S]*)\1\s*$/, '$2');
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Name and description of a skill. Without front matter, the first heading and paragraph have to do. */
export function describeSkill(source: string): { name: string; description: string } {
  const { props, error, body } = splitFrontMatter(source);
  const prop = (name: string): string => oneLine(typeof props[name] === 'string' ? props[name] : error ? rescue(source, name) : '');
  const blocks = body.split(/\r?\n\s*\r?\n/).map((block) => block.trim());
  const heading = /^#{1,3}\s+(.+)$/m.exec(body)?.[1] ?? '';
  const paragraph = blocks.find((block) => block && !/^(?:[#|>`~<-]|---)/.test(block)) ?? '';
  return { name: prop('name') || oneLine(heading), description: prop('description') || oneLine(paragraph) };
}

export interface SkillCache {
  key: string;
  info: SkillInfo;
}

/** Name and description for the list. Reads the file only when it changed since `known`. Null when it is not a skill. */
export async function readInfo({ id, folder, source, plugin }: SkillPlace, known?: SkillCache): Promise<SkillCache | null> {
  const file = nodePath.join(folder, FILE);
  try {
    const [stat, dir] = await Promise.all([fs.stat(file), fs.stat(folder)]);
    const key = `${stat.mtimeMs} ${stat.size} ${dir.mtimeMs}`;
    if (known?.key === key) return known;
    if (!stat.isFile() || stat.size > MAX_SKILL) return null;
    const [text, inside] = await Promise.all([fs.readFile(file, 'utf8'), fs.readdir(folder)]);
    const { name, description } = describeSkill(text.replace(/^\uFEFF/, ''));
    if (!name && !description) return null;
    const hasScripts = inside.some((entry) => entry === 'scripts' || SCRIPT.test(entry));
    return { key, info: { id, name: name || nodePath.basename(folder), description, source, plugin, hasScripts } };
  } catch {
    return null;
  }
}

export const readText = async (folder: string): Promise<string> => (await fs.readFile(nodePath.join(folder, FILE), 'utf8')).replace(/^\uFEFF/, '');

/** The other files of a skill. Links are left out, and so is what tools leave behind. */
export async function listFiles(folder: string): Promise<string[]> {
  const files: string[] = [];
  const walk = async (path: string): Promise<void> => {
    const entries = await fs.readdir(nodePath.join(folder, path), { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (files.length >= MAX_FILES || /^\.|^(?:node_modules|__pycache__)$/.test(entry.name)) continue;
      const next = path ? `${path}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(next);
      else if (entry.isFile() && next !== FILE) files.push(next);
    }
  };
  await walk('');
  return files;
}

export const isScript = (path: string): boolean => SCRIPT.test(path);
