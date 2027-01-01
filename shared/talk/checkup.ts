import { listed } from './words.ts';

/** One thing that Atlas needs, and how it is. */
export interface Check {
  name: string;
  /** "off" is a choice, and no problem. */
  state: 'works' | 'off' | 'broken';
  /** What is the matter, and what to do about it. */
  text: string;
}

const ASKS = /^(?:(?:is|are) (?:everything|all|it|you|things) (?:all )?(?:working|ok(?:ay)?|alright|all right|fine|set up)(?: (?:right|properly|correctly|now))*|(?:do|run|start|make) (?:a |an |the |your )?(?:self[- ]?(?:check|test)|check[- ]?up|system check|diagnos(?:is|tics?)|health check)(?: on yourself)?|(?:self[- ]?(?:check|test)|check[- ]?up|system check|diagnostics)|(?:check|test) (?:yourself|all systems|your systems?)|what(?:'s| is) wrong(?: with you)?|what(?:'s| is) (?:not working|broken)|why (?:can't|cant|don't|didn't|won't|aren't) you (?:hear(?:ing)?|listen(?:ing)?|answer(?:ing)?|talk(?:ing)?|respond(?:ing)?|work(?:ing)?)(?: (?:to )?me)?|systems? status|status report)$/i;
export const isCheckup = (text: string): boolean => ASKS.test(text);

/** For the ear: only what needs somebody. */
export function sayCheckup(checks: Check[]): string {
  const broken = checks.filter(({ state }) => state === 'broken');
  const works = checks.filter(({ state }) => state === 'works');
  if (!broken.length) return `Everything works: ${listed(works.map(({ name }) => name.replace(/^(?!Claude|Chrome)./, (first) => first.toLowerCase())))}.`;
  return `${broken.length === 1 ? 'One thing needs' : `${broken.length} things need`} you. ${broken.map(({ text }) => text).join(' ')}${works.length ? ' The rest works.' : ''}`;
}
