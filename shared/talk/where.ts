/** A screen, the way somebody calls it. "Both" is every one of them. */
export type Screen = 'here' | 'mac' | 'monitor' | 'other' | 'both';
export type Side = 'left' | 'right' | 'split';

/** Where a window should go. Without a screen it stays on the one that Atlas is on. */
export interface Where {
  screen: Screen;
  side: Side | null;
}

const SCREEN = '(?:screens?|monitors?|displays?|desktops?)';
const ENDS = String.raw`(?=$|[\s,.])`;
const SCREENS: [RegExp, Screen][] = [
  [new RegExp(String.raw`\s*\b(?:on|to|onto|across) (?:both|all|the two|two)(?: of)?(?: (?:my|the))?(?: ${SCREEN})?${ENDS}`, 'i'), 'both'],
  [new RegExp(String.raw`\s*\b(?:on|to|onto|of) (?:my |the )(?:other|next) (?:${SCREEN}|one)${ENDS}`, 'i'), 'other'],
  [new RegExp(String.raw`\s*\b(?:on|to|onto|of) (?:my |the )(?:(?:second|big|bigger|large|external|extra) )?${SCREEN}${ENDS}`, 'i'), 'monitor'],
  [new RegExp(String.raw`\s*\b(?:on|to|onto|of) (?:my |the )(?:mac(?:book)?|laptop|small|built-in|main)(?: ${SCREEN})?${ENDS}`, 'i'), 'mac'],
  [new RegExp(String.raw`\s*\b(?:over |right )?(?:here|on this (?:${SCREEN}|one))$`, 'i'), 'here'],
];
const SIDES: [RegExp, Side][] = [
  [/\s*\b(?:side by side|next to each other|beside each other|split(?: screen)?)(?=$|[\s,.])/i, 'split'],
  [/\s*\b(?:on|to|in) the (left|right)(?:[- ]hand)?(?: (?:side|half))?(?=$|[\s,.])/i, 'left'],
];
const WINDOW = /\s*\bin (?:an?(?:other)?|its|their|separate|new|own|two)(?: (?:new|separate|own|extra))* windows?(?=$|[\s,.])/i;

/** Takes the words about a screen, a side or a window out of what somebody wants to open. */
export function takeWhere(text: string): { rest: string; where: Where | null } {
  let rest = text;
  let screen: Screen | null = null;
  let side: Side | null = null;
  // The side first, because "on the left of my monitor" has both.
  for (const [pattern, name] of SIDES) {
    const found = pattern.exec(rest);
    if (!found || side) continue;
    side = found[1] ? (found[1].toLowerCase() as Side) : name;
    rest = rest.replace(pattern, '');
  }
  for (const [pattern, name] of SCREENS) {
    if (screen || !pattern.test(rest)) continue;
    screen = name;
    rest = rest.replace(pattern, '');
  }
  const isWindow = WINDOW.test(rest);
  rest = rest.replace(WINDOW, '').replace(/\s+/g, ' ').trim();
  return { rest, where: screen || side || isWindow ? { screen: screen ?? 'here', side } : null };
}
