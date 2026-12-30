import type { ChromeProfile } from '../types.ts';

/** The folder of a profile, from the "Profile Path" that chrome://version shows or by itself. Null for anything else. */
export const profileFolder = (path: string): string | null => /(?:^|[/\\])(Default|Profile \d{1,3})[/\\]?$/.exec(path.trim())?.[1] ?? null;

const CHROME = /\b(?:(?:google )?chrome|profile|account|browser)\b/gi;

/** The profile in "my school Chrome", "Chrome with my school account" or "my other Chrome profile", or null. */
export function profileNamed(words: string, profiles: ChromeProfile[]): ChromeProfile | null {
  if (words.search(CHROME) < 0) return null;
  const name = words.toLowerCase().replace(/'s\b/g, '').replace(CHROME, ' ').replace(/\b(?:in|with|on|for|using|under|from|my|the|a|up|to)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const found = profiles.find((one) => one.name === name);
  return found ?? (/^(?:other|second|different|another)$/.test(name) && profiles.length === 1 ? profiles[0]! : null);
}
