import type { Run } from '../shared/types.ts';
import type { Core } from './context.ts';
import type { SkillLibrary } from './skills.ts';

/** Runs skills one after the other and keeps their drafts until someone approves them. */
export class RunQueue {
  static async open(_core: Core, _skills: SkillLibrary): Promise<RunQueue> {
    return new RunQueue();
  }
  list(): Run[] {
    return [];
  }
  close(): void {}
}
