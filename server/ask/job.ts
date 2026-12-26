import type { Ask } from '../../shared/types.ts';
import { titleOf } from '../../shared/paths.ts';

/** The small model does this well and costs little. The large one is a choice. */
export const modelFor = ({ strong }: Pick<Ask, 'strong'>): string => (strong ? 'opus' : 'haiku');

/** What a run is called before there is a draft. */
export function askName({ kind }: Pick<Ask, 'kind'>, notePath: string | null): string {
  if (kind === 'week') return 'Plan a week';
  if (kind === 'month') return 'Plan a month';
  return kind === 'fill' ? `Fill in ${titleOf(notePath ?? '')}` : 'Question';
}
