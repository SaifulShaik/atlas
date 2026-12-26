import type { ClaudeStatus, SkillFile, SkillMeta } from '../shared/types.ts';
import { claudeStatus } from './claude.ts';
import type { Core } from './context.ts';
import { claudeDir, findSkills, isScript, listFiles, readInfo, readText, type SkillCache, type SkillPlace } from './skills/find.ts';
import { makeSorter } from './skills/sort.ts';

export interface OpenSkill extends SkillFile {
  /** Its folder on this computer. Never sent to the page. */
  folder: string;
}

/** Finds the Claude skills on this computer and sorts them into areas. Only reads, and never runs what it finds. */
export class SkillLibrary {
  readonly #core: Core;
  #cache = new Map<string, SkillCache>();
  #sorted = { key: '', areas: new Map<string, SkillMeta['area']>() };

  private constructor(core: Core) {
    this.#core = core;
  }

  static async open(core: Core): Promise<SkillLibrary> {
    return new SkillLibrary(core);
  }

  async list(): Promise<SkillMeta[]> {
    return (await this.#look()).map(({ meta }) => meta);
  }

  async read(id: string): Promise<OpenSkill | null> {
    const found = (await this.#look()).find(({ meta }) => meta.id === id);
    if (!found) return null;
    const { folder } = found.place;
    const [content, files] = await Promise.all([readText(folder), listFiles(folder)]);
    return { meta: { ...found.meta, hasScripts: found.meta.hasScripts || files.some(isScript) }, content, files, folder };
  }

  claude(): Promise<ClaudeStatus> {
    return claudeStatus();
  }

  close(): void {
    this.#cache.clear();
  }

  async #look(): Promise<{ place: SkillPlace; meta: SkillMeta }[]> {
    const places = await findSkills(claudeDir(), this.#core.vault.root);
    const read = await Promise.all(places.map((place) => readInfo(place, this.#cache.get(place.folder))));
    this.#cache = new Map(places.flatMap((place, i) => (read[i] ? [[place.folder, read[i]]] : [])));
    const area = this.#sorter();
    return places
      .flatMap((place, i) => (read[i] ? [{ place, meta: { ...read[i].info, area: area(read[i]) } }] : []))
      .sort((a, b) => a.meta.name.localeCompare(b.meta.name, undefined, { sensitivity: 'base' }));
  }

  /** The founder's own choice counts, then the words in the description. Remembers its answers until the areas change. */
  #sorter(): (skill: SkillCache) => SkillMeta['area'] {
    const { areas, skills } = this.#core.settings.value;
    const key = JSON.stringify(areas);
    if (this.#sorted.key !== key) this.#sorted = { key, areas: new Map() };
    const { areas: known } = this.#sorted;
    const sort = makeSorter(areas);
    return ({ key: version, info }) => {
      const chosen = skills.areas[info.id];
      if (chosen !== undefined) return areas.some(({ id }) => id === chosen) ? chosen : null;
      const mark = `${info.id} ${version}`;
      if (!known.has(mark)) known.set(mark, sort(info).area);
      return known.get(mark)!;
    };
  }
}
