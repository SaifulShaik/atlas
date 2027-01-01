import { digits } from './desk.ts';

/** Small sums and measures that need no Claude: "18 percent of 240", "5 miles in kilometres". */

const N = String.raw`(-?\d+(?:\.\d+)?)`;
const ASK = /^(?:(?:what(?:'s| is| are)|whats|how much (?:is|are)|calculate|work out|compute|convert|how many .+? (?:are|is) in|tell me) )?(.+)$/i;

/** So many of the base unit are in one of these. Temperatures have a zero of their own. */
const UNITS: { names: RegExp; say: [string, string]; kind: string; size: number }[] = [
  ['millimet(?:re|er)s?|mm', 'millimetre', 'millimetres', 'length', 0.001],
  ['centimet(?:re|er)s?|cm', 'centimetre', 'centimetres', 'length', 0.01],
  ['kilomet(?:re|er)s?|kms?', 'kilometre', 'kilometres', 'length', 1000],
  ['met(?:re|er)s?|m', 'metre', 'metres', 'length', 1],
  ['inch(?:es)?', 'inch', 'inches', 'length', 0.0254],
  ['feet|foot|ft', 'foot', 'feet', 'length', 0.3048],
  ['yards?', 'yard', 'yards', 'length', 0.9144],
  ['miles?', 'mile', 'miles', 'length', 1609.344],
  ['kilograms?|kilos?|kgs?', 'kilo', 'kilos', 'weight', 1000],
  ['grams?|g', 'gram', 'grams', 'weight', 1],
  ['pounds?|lbs?', 'pound', 'pounds', 'weight', 453.59237],
  ['ounces?|oz', 'ounce', 'ounces', 'weight', 28.349523125],
  ['millilit(?:re|er)s?|ml', 'millilitre', 'millilitres', 'volume', 1],
  ['lit(?:re|er)s?|l', 'litre', 'litres', 'volume', 1000],
  ['cups?', 'cup', 'cups', 'volume', 236.588],
  ['tablespoons?|tbsp', 'tablespoon', 'tablespoons', 'volume', 14.7868],
  ['teaspoons?|tsp', 'teaspoon', 'teaspoons', 'volume', 4.92892],
  ['seconds?', 'second', 'seconds', 'time', 1],
  ['minutes?', 'minute', 'minutes', 'time', 60],
  ['hours?', 'hour', 'hours', 'time', 3600],
  ['days?', 'day', 'days', 'time', 86_400],
  ['weeks?', 'week', 'weeks', 'time', 604_800],
].map(([names, one, more, kind, size]) => ({ names: new RegExp(`^(?:${names})$`, 'i'), say: [one, more] as [string, string], kind: kind as string, size: size as number }));
const CELSIUS = /^(?:(?:degrees? )?(?:celsius|centigrade|c))$/i;
const FAHRENHEIT = /^(?:(?:degrees? )?(?:fahrenheit|f))$/i;

const unit = (words: string) => UNITS.find(({ names }) => names.test(words.trim()));
/** As many digits as somebody can use when they hear them. */
function round(value: number): string {
  const size = Math.abs(value);
  const places = size >= 100 || size === 0 ? 1 : size >= 1 ? 2 : Math.min(6, 2 - Math.floor(Math.log10(size)));
  const text = Number(value.toFixed(places)).toLocaleString('en-US', { maximumFractionDigits: 6 });
  return text === '-0' ? '0' : text;
}
const isExact = (value: number): boolean => Math.abs(Number(round(value).replaceAll(',', '')) - value) < 1e-9 * Math.max(1, Math.abs(value));
const answer = (value: number, after = ''): string | null => (Number.isFinite(value) && Math.abs(value) < 1e12 ? `${isExact(value) ? "That's" : "That's about"} ${round(value)}${after}.` : null);

function convert(value: number, from: string, to: string): string | null {
  const [c, f] = [CELSIUS, FAHRENHEIT].map((one) => [one.test(from), one.test(to)]) as [boolean[], boolean[]];
  if (c[0] && f[1]) return answer((value * 9) / 5 + 32, ' degrees Fahrenheit');
  if (f[0] && c[1]) return answer(((value - 32) * 5) / 9, ' degrees Celsius');
  const [a, b] = [unit(from), unit(to)];
  if (!a || !b || a.kind !== b.kind || a === b) return null;
  const result = (value * a.size) / b.size;
  return answer(result, ` ${b.say[round(result) === '1' ? 0 : 1]}`);
}

/** Plus and minus after times and divided by. Only numbers and signs get here, and nothing is ever run. */
function reckon(text: string): number | null {
  const parts = text.match(/\d+(?:\.\d+)?|[-+*/]/g);
  if (!parts || parts.join('') !== text.replace(/\s/g, '') || !parts.some((part) => /[-+*/]/.test(part))) return null;
  const terms: number[] = [];
  let sign = '+';
  for (let i = 0; i < parts.length; i++) {
    let part = parts[i]!;
    let isMinus = false;
    if (part === '-' && (i === 0 || /[-+*/]/.test(parts[i - 1]!))) [part, isMinus] = [parts[++i] ?? '', true];
    if (!/^\d/.test(part)) return null;
    const value = (isMinus ? -1 : 1) * Number(part);
    if (sign === '*') terms.push(terms.pop()! * value);
    else if (sign === '/') terms.push(terms.pop()! / value);
    else terms.push(sign === '-' ? -value : value);
    if (i + 1 < parts.length && !/^[-+*/]$/.test((sign = parts[++i]!))) return null;
    if (i === parts.length - 1 && /[-+*/]/.test(parts[i]!)) return null;
  }
  return terms.reduce((a, b) => a + b, 0);
}

/** What to say, or null when it is no sum. */
export function readSum(said: string): string | null {
  const text = digits(said.trim().replace(/\?+$/, '')).replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/ ?%/g, ' percent');
  const many = /^how many (.+?) (?:are|is|are there|make)?(?: ?in) (?:(-?\d+(?:\.\d+)?)|an?|one) (.+)$/i.exec(text);
  if (many) return convert(Number(many[2] ?? 1), many[3]!, many[1]!);
  const rest = ASK.exec(text)?.[1] ?? '';
  const measure = new RegExp(String.raw`^${N} ?(.+?) (?:in|to|into|as) (.+)$`, 'i').exec(rest);
  if (measure) return convert(Number(measure[1]), measure[2]!, measure[3]!);
  const part = new RegExp(String.raw`^${N} percent (?:of|off) \$?${N}( dollars)?$`, 'i').exec(rest);
  if (part) {
    const share = (Number(part[1]) / 100) * Number(part[2]);
    return answer(/percent off/i.test(rest) ? Number(part[2]) - share : share, part[3] ?? '');
  }
  const tip = new RegExp(String.raw`^${N} percent tip on \$?${N}(?: dollars)?$`, 'i').exec(rest);
  if (tip) return `The tip is ${round((Number(tip[1]) / 100) * Number(tip[2]))}, so ${round((1 + Number(tip[1]) / 100) * Number(tip[2]))} together.`;
  const root = new RegExp(String.raw`^(?:the )?square root of ${N}$`, 'i').exec(rest);
  if (root) return answer(Math.sqrt(Number(root[1])));
  const signs = rest.replace(/\bplus\b/gi, '+').replace(/\bminus\b/gi, '-').replace(/\b(?:times|multiplied by)\b|×|(?<=\d) ?x ?(?=\d)/gi, '*').replace(/\b(?:divided by|over)\b|÷/gi, '/').replace(/\bsquared\b/gi, (_, at: number, whole: string) => `*${/(\d+(?:\.\d+)?) $/.exec(whole.slice(0, at))?.[1] ?? 'x'}`);
  // "24/7" and "2026-12-31" are words, and no sums.
  if (/^\d{4}-\d|^\d+[/-]\d+(?:[/-]\d+)?$/.test(said.trim())) return null;
  const value = reckon(signs);
  return value === null ? null : answer(value);
}
