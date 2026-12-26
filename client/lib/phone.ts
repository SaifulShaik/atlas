/**
 * This page is on a phone that came in over the Wi-Fi. It may read, write and tick, and nothing else. The server
 * makes sure of that (server/phone/door.ts). The app only hides what would not work.
 */
export const ON_PHONE = typeof document !== 'undefined' && document.querySelector<HTMLMetaElement>('meta[name="atlas-phone"]')?.content === 'yes';

/** Views that need the computer. */
export const ONLY_ON_COMPUTER: ReadonlySet<string> = new Set(['tidy', 'ask', 'skills', 'review', 'settings', 'plugin']);
