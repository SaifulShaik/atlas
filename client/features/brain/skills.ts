import { useEffect, useMemo } from 'react';
import { plainName } from '../../../shared/skills.ts';
import { loadSkillList, useRuns } from '../../store/runs.ts';
import { useSettings } from '../../store/vault.ts';
import type { BrainNode } from './types.ts';

const PREFIX = 'skill:';

export const isSkill = (id: string): boolean => id.startsWith(PREFIX);
export const skillId = (id: string): string => id.slice(PREFIX.length);

const NONE: BrainNode[] = [];

/** Skills as quiet marks in the cerebellum, when the founder wants to see them. */
export function useSkillNodes(): BrainNode[] {
  const { showSkills } = useSettings().brain;
  const skills = useRuns((state) => state.skills);
  useEffect(() => {
    if (showSkills) loadSkillList().catch(() => {});
  }, [showSkills]);
  return useMemo(
    () => (showSkills && skills?.length ? skills.map(({ id, name }) => ({ id: PREFIX + id, title: plainName(name), area: null, region: 'cerebellum', hue: null, degree: 0, created: 0 })) : NONE),
    [showSkills, skills],
  );
}
