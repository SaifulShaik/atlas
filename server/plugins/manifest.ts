import { oneLine } from '../../shared/plugins.ts';
import type { PluginInfo, PluginRight } from '../../shared/types.ts';

export type Manifest = Pick<PluginInfo, 'name' | 'version' | 'description' | 'author' | 'may' | 'problem'>;

const VERSION = /^\d+\.\d+\.\d+$/;

/** True when version `a` is older than version `b`. */
export function isOlder(a: string, b: string): boolean {
  const [left, right] = [a, b].map((version) => version.split('.').map((part) => parseInt(part, 10) || 0));
  const at = right!.findIndex((part, index) => part !== (left![index] ?? 0));
  return at >= 0 && (left![at] ?? 0) < right![at]!;
}

/** Reads manifest.json, however broken it is. `problem` says in plain words what to repair. */
export function readManifest(source: string | null, folder: string, atlas: string): Manifest {
  const broken = (problem: string, known: Partial<Manifest> = {}): Manifest => ({ name: oneLine(folder, 60) || 'Plugin', version: '', description: '', author: null, may: [], ...known, problem });

  if (source === null) return broken('There is no manifest.json in its folder.');
  let from: Record<string, unknown>;
  try {
    const value: unknown = JSON.parse(source.replace(/^\uFEFF/, ''));
    if (!value || typeof value !== 'object' || Array.isArray(value)) return broken('manifest.json must be one object in curly brackets.');
    from = value as Record<string, unknown>;
  } catch (error) {
    const line = /\(line (\d+)/.exec(String(error))?.[1];
    return broken(`manifest.json is not valid JSON. Look for a missing comma or quote${line ? ` near line ${line}` : ''}.`);
  }

  const asked = from.may ?? [];
  const known: Manifest = {
    name: oneLine(from.name, 60) || oneLine(folder, 60),
    version: oneLine(from.version, 20),
    description: oneLine(from.description, 200),
    author: oneLine(from.author, 60) || null,
    may: [],
    problem: null,
  };
  if (!/^[a-z\d]+(?:-[a-z\d]+)*$/.test(folder) || folder.length > 40) return broken('Its folder may only have lower-case letters, digits and single dashes in its name.', known);
  if (from.id !== folder) return broken(`The folder is called "${folder}", but the id in manifest.json is ${from.id === undefined ? 'missing' : `"${oneLine(String(from.id), 60)}"`}. Make them the same.`, known);
  if (!oneLine(from.name, 60)) return broken('manifest.json needs a "name".', known);
  if (!VERSION.test(known.version)) return broken('manifest.json needs a "version" such as "1.0.0".', known);
  if (!Array.isArray(asked) || asked.some((right) => right !== 'read' && right !== 'write')) return broken('"may" in manifest.json can only hold "read" and "write".', known);
  const may: PluginRight[] = asked.includes('write') ? ['read', 'write'] : asked.length ? ['read'] : [];
  if (from.atlas !== undefined) {
    const needs = oneLine(from.atlas, 20);
    if (!VERSION.test(needs)) return broken('"atlas" in manifest.json must be a version such as "0.1.0".', known);
    if (isOlder(atlas, needs)) return broken(`It needs Atlas ${needs} or newer. You have ${atlas}.`, known);
  }
  return { ...known, may };
}
