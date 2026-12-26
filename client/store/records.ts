import type { BrainRegion } from '../../shared/types.ts';
import { readDefects, rednessOf, type Defect } from '../../shared/defects.ts';
import { readSubscriptions, type Subscription } from '../../shared/subscriptions.ts';
import { lastOf, useVault } from './vault.ts';

/** Subscriptions and defects, read from the notes once after each change. */
export const subscriptionsOf = lastOf(({ notes, settings }): Subscription[] => readSubscriptions(notes.values(), settings));
export const useSubscriptions = (): Subscription[] => useVault((state) => subscriptionsOf(state));

export const defectsOf = lastOf(({ notes, settings }): Defect[] => readDefects(notes.values(), settings));
export const useDefects = (): Defect[] => useVault((state) => defectsOf(state));

export type Redness = Partial<Record<BrainRegion, number>>;

const NONE: Redness = {};

const rednessIn = lastOf((state): Redness => {
  const { settings } = state;
  if (!settings.brain.showDefects) return NONE;
  const red = Array.from(rednessOf(defectsOf(state)), ([id, strength]) => [settings.areas.find((area) => area.id === id)?.region ?? 'brainstem', strength]);
  return red.length ? (Object.fromEntries(red) as Redness) : NONE;
});

/** How red each region of the brain is. Empty while nothing is wrong, or when it should not show. */
export const useRedness = (): Redness => useVault((state) => rednessIn(state));
