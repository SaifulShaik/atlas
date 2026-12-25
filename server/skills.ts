import type { ClaudeStatus, SkillFile, SkillMeta } from '../shared/types.ts';
import type { Core } from './context.ts';

/** Finds the Claude skills on this computer and sorts them into areas. */
export class SkillLibrary {
  static async open(_core: Core): Promise<SkillLibrary> {
    return new SkillLibrary();
  }
  async list(): Promise<SkillMeta[]> {
    return [];
  }
  async read(_id: string): Promise<SkillFile | null> {
    return null;
  }
  async claude(): Promise<ClaudeStatus> {
    return { found: false, version: null, problem: 'Not checked yet.' };
  }
  close(): void {}
}
