/** Somebody goes out: what to say now, and what to ask when they are back. */
export interface Outing {
  wish: string;
  question: string;
}

const GO = String.raw`(?:i(?:'m| am) |i(?:'ll| will) be )?(?:(?:just |now )*(?:going|heading|off|leaving|popping)(?: (?:out|off|over))?)`;
const NOW = String.raw`(?: (?:now|quickly|real quick|for a bit|for a while|then))?`;
/** Another day or time is a plan, and no goodbye. */
const LATER = /\b(?:tomorrow|tonight|later|soon|next|on (?:mon|tues|wednes|thurs|fri|satur|sun)day|at \d|at (?:noon|midday)|in (?:an?|\d+|half) |every|not|to bed|to sleep|crazy|home)\b/i;
const FOR = new RegExp(`^${GO} (?:for|on) (?:an?|my|some|the) ([\\p{L}][\\p{L} '-]{1,30}?)${NOW}$`, 'iu');
const TO = new RegExp(`^${GO} to (?:(the|my|an?) )?([\\p{L}][\\p{L} '-]{1,30}?)${NOW}$`, 'iu');
const OUT = new RegExp(`^(?:${GO}(?: the house)?${NOW}|(?:i'll |i will )?(?:be )?(?:right back|back soon)|see you(?: later)?)$`, 'i');
/** Without "the", most words after "to" are something to do: "I'm going to call Ana". */
const PLACES = /^(?:work|school|church|class|training|practice|lunch|dinner|breakfast|town|uni|university|college)$/i;
const BACK = /^(?:(?:hey |hi |ok )?i(?:'m| am) (?:back|home|back home|home again)(?: again| now)?|(?:back|home) again|back home)$/i;

const few = (words: string): boolean => words.split(' ').length <= 4;

/** "I'm going out for a run" and the like, or null. */
export function readOuting(text: string): Outing | null {
  if (OUT.test(text)) return /^(?:going|heading|off|leaving|popping)$/i.test(text) ? null : { wish: 'See you later.', question: 'How was it out there?' };
  if (LATER.test(text)) return null;
  const what = FOR.exec(text)?.[1];
  if (what && few(what)) return { wish: `Have a good ${what}.`, question: `How was your ${what}?` };
  const [, the, place] = TO.exec(text) ?? [];
  if (!place || !few(place) || (!the && !PLACES.test(place))) return null;
  return { wish: 'Have a good time.', question: `How was ${the ? `${/^my$/i.test(the) ? 'your' : 'the'} ` : ''}${place}?` };
}

export const isBack = (text: string): boolean => BACK.test(text);

const NAME = /^(?:(?:please )?call me|my name is|my name's) ([\p{L}][\p{L}'-]{1,29})$/iu;
const NO_NAME = /^(?:back|later|tomorrow|today|tonight|when|crazy|at|on|in|please|now|again|not|maybe)$/i;

/** "Call me Ana", or null. */
export function readName(text: string): string | null {
  const name = NAME.exec(text)?.[1];
  return name && !NO_NAME.test(name) ? name.charAt(0).toUpperCase() + name.slice(1) : null;
}

/** The same words as in Nearness.swift, for somebody who says that they are back. */
export const greeting = (name: string, question: string | null): string => `Hey${name && ` ${name}`}, ${question ? question.charAt(0).toLowerCase() + question.slice(1) : 'welcome back.'}`;
