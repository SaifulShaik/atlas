/** A light touch of colour for code: comments, text in quotes and the words of the language. Nothing more. */

export type CodeKind = 'comment' | 'string' | 'word';

export interface CodePart {
  from: number;
  to: number;
  kind: CodeKind;
}

const SLASHES = String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`;
const HASH = String.raw`(?<![^\s;])#[^\n]*`;
const DASHES = String.raw`--[^\n]*`;
const TAGS = String.raw`<!--[\s\S]*?(?:-->|$)`;

const COMMENTS: [languages: RegExp, comment: string][] = [
  [/^(?:js|jsx|ts|tsx|javascript|typescript|mjs|json5?|jsonc|java|kotlin|kt|swift|go|rust|rs|c|h|cpp|c\+\+|cs|csharp|dart|scala|php|css|scss|less|proto|solidity|groovy)$/, SLASHES],
  [/^(?:py|python|rb|ruby|sh|bash|zsh|shell|fish|yaml|yml|toml|r|perl|pl|make|makefile|dockerfile|docker|elixir|ex|nix|ini|conf|env|tf|hcl|graphql|gql)$/, HASH],
  [/^(?:sql|postgres|postgresql|mysql|sqlite|lua|haskell|hs|elm|ada)$/, DASHES],
  [/^(?:html|xml|svg|vue|svelte)$/, TAGS],
];

const WORDS = new Set(
  (
    'abstract and as async await begin break case catch class const continue def default defer del delete do done echo elif else end enum esac except export extends extern false False fi final finally ' +
    'fn for foreach from func function go if impl implements import in interface is lambda let local loop match mod module mut namespace new nil none None not null or override package pass private protected ' +
    'pub public raise readonly require return self static struct super switch then this throw trait true True try type typeof undefined unless until use using val var void when where while with yield'
  ).split(' '),
);
const SQL_WORDS = new Set(
  ('add all alter and as asc begin between by case commit create cross default delete desc distinct drop else end exists false foreign from full group having if in index inner insert into is join key left like limit not null offset on or order outer primary references replace returning right rollback select set table then true union unique update using values view when where with').split(' '),
);

const STRING = String.raw`"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|` + '`(?:\\\\.|[^`\\\\])*`?';

/** Long blocks stay plain, so typing in them is never slow. */
const LIMIT = 30_000;

export function codeParts(code: string, language: string): CodePart[] {
  const comment = COMMENTS.find(([names]) => names.test(language.toLowerCase()))?.[1];
  const known = (word: string): boolean => (comment === DASHES ? SQL_WORDS.has(word.toLowerCase()) : WORDS.has(word));
  if (!comment || code.length > LIMIT) return [];
  const parts: CodePart[] = [];
  for (const match of code.matchAll(new RegExp(`(${comment})|(${STRING})|[A-Za-z_$][\\w$]*`, 'g'))) {
    const kind = match[1] !== undefined ? 'comment' : match[2] !== undefined ? 'string' : known(match[0]) ? 'word' : null;
    if (kind) parts.push({ from: match.index, to: match.index + match[0].length, kind });
  }
  return parts;
}
