import type { PluginRight } from './types.ts';

/** What a plugin may ask for, in the words the consent window uses. */
export const RIGHTS: Record<PluginRight, string> = {
  read: 'Read all your notes',
  write: 'Change your notes and write new ones',
};

/** Characters that cannot be seen, or that turn text around. They could make a name look like another one. */
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;

/** One plain line from text that somebody else wrote. */
export const oneLine = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
