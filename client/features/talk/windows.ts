import type { Setup } from '../../../shared/talk/fast.ts';
import { listed } from '../../../shared/talk/words.ts';
import type { Where } from '../../../shared/talk/where.ts';
import { titleOf } from '../../../shared/paths.ts';
import { go, toHref } from '../../app/router.ts';
import { buddyApp, hasWindows, windowsApp } from '../../lib/macApp.ts';
import { openDaily, updateSettings } from '../../store/actions.ts';
import { openNote } from '../../store/tabs.ts';
import { useUi } from '../../store/ui.ts';
import { useVault } from '../../store/vault.ts';
import type { Place } from './commands.ts';
import type { Outcome } from './save.ts';

export interface Opening {
  place: Place;
  /** Without it, the place opens in this window. */
  where?: Where;
}

/** Names of the apps on this Mac, asked for once. A browser has none. */
let apps: string[] = [];
export const appNames = (): string[] => apps;
export async function findApps(): Promise<void> {
  if (hasWindows() && !apps.length) apps = await windowsApp.apps().catch(() => []);
}

/** Somebody who talks beside another app does not see this window yet. */
export const bringForward = (): void => void (useUi.getState().aside && buddyApp.window());

/** Opens places in this window. The first one is the one to look at, so it comes last. */
async function openHere(places: Place[]): Promise<void> {
  if (places.length) bringForward();
  for (const { to } of places.toReversed()) {
    const day = to.view === 'note' && !useVault.getState().notes.has(to.path) ? titleOf(to.path) : null;
    if (day) await openDaily(day);
    else if (to.view === 'note') openNote(to.path, { newTab: true });
    else go(to);
  }
}

/** Opens everything where it should go. Says what was different from what somebody asked for. */
export async function openPlaces(openings: Opening[]): Promise<string> {
  const isThere = ({ to }: Place): boolean => to.view !== 'note' || useVault.getState().notes.has(to.path);
  const inWindows = hasWindows() ? openings.filter(({ place, where }) => where && isThere(place)) : [];
  const here = openings.filter((one) => !inWindows.includes(one)).map(({ place }) => place);
  // Side by side on this screen means next to this window, which shows the first one.
  const first = !here.length && inWindows.length > 1 ? inWindows.find(({ where }) => where!.side === 'split' && where!.screen === 'here') : undefined;
  await openHere(first ? [first.place] : here);
  if (!inWindows.length) return openings.some(({ where }) => where) && !hasWindows() ? 'Windows of their own need the Atlas app on a Mac.' : '';
  const { isMissing } = await windowsApp.open(inWindows.slice(0, 6).map((one) => ({ path: toHref(one.place.to), screen: one.where!.screen, side: one.where!.side, isMain: one === first })));
  return isMissing ? 'I only see one screen, so everything is on it.' : '';
}

/** Opens other apps, by names that somebody said and that are on this Mac. */
export async function launch(names: string[]): Promise<string> {
  const [opened, failed]: [string[], string[]] = [[], []];
  for (const name of names) ((await windowsApp.launch(name).catch(() => null)) ? opened : failed).push(name);
  return [opened.length && `${listed(opened)} ${opened.length === 1 ? 'is' : 'are'} open.`, failed.length && `${listed(failed)} did not open.`].filter(Boolean).join(' ');
}

/** Opens websites that the Mac app knows, or searches one. */
export async function visit(names: string[], words?: string): Promise<string> {
  const failed: string[] = [];
  for (const name of names) if (!(await windowsApp.visit(name, words).catch(() => null))) failed.push(name);
  if (failed.length) return `${listed(failed)} did not open.`;
  return words ? `Here is what ${listed(names)} finds.` : `${listed(names)} ${names.length === 1 ? 'is' : 'are'} open.`;
}

/** Remembers a setup in the words of the person. An older one with this name comes back with "undo that". */
export async function keepSetup(setup: Setup): Promise<Outcome> {
  const before = useVault.getState().settings.talk.setups;
  const put = (setups: Setup[]): Promise<boolean> => updateSettings({ talk: { setups } });
  if (!(await put([...before.filter(({ name }) => name !== setup.name), setup]))) return { failed: 'That could not be saved.' };
  const undo = async (): Promise<void> => {
    const old = before.find(({ name }) => name === setup.name);
    const now = useVault.getState().settings.talk.setups.filter(({ name }) => name !== setup.name);
    if (!(await put(old ? [...now, old] : now))) throw new Error('The setup is still there.');
  };
  return { saved: { where: 'Setup', what: `${setup.name}: ${setup.say}`, undo } };
}
