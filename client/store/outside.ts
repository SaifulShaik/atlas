import { create } from 'zustand';
import { NO_OUTSIDE, type Outside } from '../../shared/outside.ts';
import { api } from '../lib/api.ts';
import { useVault } from './vault.ts';

/** Weather and news. Asked for when somebody looks at the day, and not again for a while. */
export const useOutside = create<Outside>()(() => NO_OUTSIDE);

const FRESH = 15 * 60_000;
let last = { at: 0, what: '' };
let asking: Promise<void> | null = null;

/** Never fails and never takes longer than `patience`. What comes later still shows up. */
export function lookOutside(patience = 3000): Promise<void> {
  const { city, news } = useVault.getState().settings.talk;
  const what = JSON.stringify([city, news]);
  if (!city && !news.length) {
    useOutside.setState(NO_OUTSIDE);
    return Promise.resolve();
  }
  if (last.what !== what || Date.now() - last.at > FRESH) {
    last = { at: Date.now(), what };
    asking = api.outside().then(
      (found) => {
        useOutside.setState(found);
        if (city && !found.weather) last.at = 0;
      },
      () => void (last.at = 0),
    );
  }
  return Promise.race([asking ?? Promise.resolve(), new Promise<void>((resolve) => setTimeout(resolve, patience))]);
}
