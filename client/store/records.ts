import type { AreaId, BrainRegion, NotePath } from '../../shared/types.ts';
import { isOpen, readDefects, rednessOf, worstFirst, type Defect } from '../../shared/defects.ts';
import { dueSoon, readSubscriptions, type Subscription } from '../../shared/subscriptions.ts';
import { lastOf, useVault } from './vault.ts';

/** Subscriptions and defects, read from the notes once after each change. */
export const subscriptionsOf = lastOf(({ notes, settings }): Subscription[] => readSubscriptions(notes.values(), settings));
export const useSubscriptions = (): Subscription[] => useVault((state) => subscriptionsOf(state));

export const defectsOf = lastOf(({ notes, settings }): Defect[] => readDefects(notes.values(), settings));
export const useDefects = (): Defect[] => useVault((state) => defectsOf(state));

/** Notes with a mark of their own in the brain. Solved and cancelled ones are plain notes again. */
export const marksOf = lastOf((state, day): ReadonlyMap<NotePath, 'subscription' | 'soon' | 'defect'> => {
  const subs = subscriptionsOf(state).filter(({ status }) => status !== 'cancelled');
  const soon = dueSoon(subs, day, state.settings.reminders.days);
  const defects = state.settings.brain.showDefects ? defectsOf(state).filter(isOpen) : [];
  return new Map([...subs.map(({ path }) => [path, 'subscription'] as const), ...soon.map(({ path }) => [path, 'soon'] as const), ...defects.map(({ path }) => [path, 'defect'] as const)]);
});

export const useOpenDefects = (): number => useVault((state) => defectsOf(state).filter(isOpen).length);

/** Open defects of each area, the worst first. Empty while the brain should not show them. */
export const shownDefects = lastOf((state): Map<AreaId | null, Defect[]> => (state.settings.brain.showDefects ? Map.groupBy(defectsOf(state).filter(isOpen).sort(worstFirst), ({ area }) => area) : new Map()));

export type Redness = Partial<Record<BrainRegion, number>>;

const NONE: Redness = {};
let latest = NONE;

/** The same object as before while nothing changed, so that an edit elsewhere does not touch the brain. */
function steady(next: Redness): Redness {
  if (JSON.stringify(next) !== JSON.stringify(latest)) latest = next;
  return latest;
}

const rednessIn = lastOf((state): Redness => {
  const { settings } = state;
  if (!settings.brain.showDefects) return NONE;
  const red = Array.from(rednessOf(defectsOf(state)), ([id, strength]) => [settings.areas.find((area) => area.id === id)?.region ?? 'brainstem', strength]);
  return steady(Object.fromEntries(red) as Redness);
});

/** How red each region of the brain is. Empty while nothing is wrong, or when it should not show. */
export const useRedness = (): Redness => useVault((state) => rednessIn(state));
