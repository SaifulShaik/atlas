/** Names people say for apps that are called something else on a Mac. Only used when the app is there. */
const CALLED: Record<string, string[]> = {
  'visual studio code': ['vs code', 'vscode', 'code'],
  'system settings': ['mac settings', 'system preferences', 'computer settings'],
  messages: ['imessage', 'texts', 'my texts', 'text messages'],
  music: ['apple music'],
  maps: ['apple maps'],
  mail: ['email', 'emails', 'apple mail'],
  'quicktime player': ['quicktime'],
  'davinci resolve': ['davinci', 'da vinci', 'da vinci resolve', 'resolve'],
  'activity monitor': ['task manager'],
  facetime: ['face time'],
};

const plain = (name: string): string => name.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/\.(?:us|app)\b/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const tight = (name: string): string => plain(name).replaceAll(' ', '');

/** Whether two words differ by one letter only, as when something was heard a little wrong. */
function isClose(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 5) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [restA, restB] = [a.slice(i), b.slice(i)];
  return restA.slice(1) === restB.slice(1) || restA === restB.slice(1) || restA.slice(1) === restB;
}

/** The app somebody means, by the name it has on this Mac. Null when none fits, or when two fit equally well. */
export function appNamed(said: string, apps: readonly string[]): string | null {
  const wanted = plain(said.replace(/^(?:(?:up|my|the) )+/i, '').replace(/ (?:app|application|program)$/i, ''));
  if (!wanted) return null;
  const joined = wanted.replaceAll(' ', '');
  const same = apps.find((app) => plain(app) === wanted) ?? apps.find((app) => tight(app) === joined);
  if (same) return same;
  const nick = apps.find((app) => CALLED[plain(app)]?.includes(wanted));
  if (nick) return nick;
  // "Chrome" for "Google Chrome", but not "Google" alone.
  const words = wanted.split(' ');
  const last = apps.filter((app) => plain(app).endsWith(` ${wanted}`));
  if (last.length === 1) return last[0]!;
  const part = apps.filter((app) => words.length > 1 && words.every((word) => plain(app).split(' ').includes(word)));
  if (part.length === 1) return part[0]!;
  const close = apps.filter((app) => isClose(tight(app), joined));
  return close.length === 1 ? close[0]! : null;
}

/** Websites that open by name. The Mac app has the same list with their addresses, and opens no others. */
export const SITES: Record<string, string[]> = {
  YouTube: ['youtube', 'you tube'],
  Google: ['google'],
  Gmail: ['gmail', 'g mail', 'google mail'],
  'New Google Doc': ['google doc', 'a google doc', 'new google doc', 'a new google doc'],
  'Google Drive': ['google drive', 'drive', 'my drive'],
  'Google Docs': ['google docs'],
  'Google Sheets': ['google sheets'],
  'Google Slides': ['google slides'],
  'Google Calendar': ['google calendar'],
  'Google Maps': ['google maps'],
  GitHub: ['github', 'git hub'],
  Claude: ['claude'],
  ChatGPT: ['chatgpt', 'chat gpt'],
  Notion: ['notion'],
  Spotify: ['spotify'],
  WhatsApp: ['whatsapp', 'whats app'],
  Instagram: ['instagram', 'insta'],
  TikTok: ['tiktok', 'tik tok'],
  LinkedIn: ['linkedin', 'linked in'],
  Reddit: ['reddit'],
  X: ['x', 'twitter'],
  Netflix: ['netflix'],
  Amazon: ['amazon'],
};
export const siteNamed = (said: string): string | null => {
  const wanted = plain(said.replace(/^(?:(?:up|my|the) )+/i, '').replace(/ (?:website|site|page|\.?com)$/i, ''));
  return Object.entries(SITES).find(([, names]) => names.includes(wanted))?.[0] ?? null;
};

export type SearchSite = 'Google' | 'YouTube' | 'Google Maps';
const SEARCHES: [RegExp, SearchSite][] = [
  [/^(?:search|look) (?:on )?youtube for (.+)$/i, 'YouTube'],
  [/^(?:search|look) for (.+) on youtube$/i, 'YouTube'],
  [/^(?:search|find) (.+) on youtube$/i, 'YouTube'],
  [/^(?:search|look) (?:on )?(?:google )?maps for (.+)$/i, 'Google Maps'],
  [/^(?:google|search (?:on )?google for|search the (?:web|internet) for|look up) (.+?)(?: on google)?$/i, 'Google'],
  [/^search for (.+) on (?:google|the (?:web|internet))$/i, 'Google'],
];

/** "Search YouTube for bread" and the like, or null. */
export function readSearch(text: string): { site: SearchSite; words: string } | null {
  for (const [pattern, site] of SEARCHES) {
    const words = pattern.exec(text)?.[1]?.trim();
    if (words) return { site, words };
  }
  return null;
}
