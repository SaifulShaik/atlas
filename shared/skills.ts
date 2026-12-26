/**
 * Skill descriptions are written for a machine that has to pick one: long, full of
 * "Use when…" and trigger words. These helpers turn them into text for people.
 */

const SPELLING = new Map(
  (
    'A11y ADR AEO AI API AWS B2B B2C CAPA CEO CFO CHRO CI CISO CLI CMO COO CPO CRA CRM CRO CSS CSV CTO CV DB DNS DOCX DORA ERP ETL EU FAQ FDA GCP GDPR GEO GTM HR HTML HTTP ICP ISMS ISO IT JSON KPI LLM MBA MCP MDR ML MVP ' +
    'NDA NIS2 NPS OKR PDF PM PMM PPTX PR PRD QA QMS RAG RFP ROI SaaS SDK SEO SLA SLO SMS SOC SOC2 SOP SQL SSH SSO TDD TV UI URL US UX VC VP XLSX XML YAML iOS IoT macOS ' +
    'Android Asana Atlassian Azure Claude Confluence Docker Excel Facebook Figma GitHub GitLab Gmail Google GraphQL HubSpot Instagram JavaScript Jira Kubernetes Linear LinkedIn Notion NotebookLM Obsidian OpenAI Playwright ' +
    'PostgreSQL PowerPoint Python React Reddit Salesforce Shopify Slack Stripe Supabase Terraform TikTok Twitter TypeScript Vercel WordPress Xcode YouTube Zapier'
  )
    .split(' ')
    .map((word) => [word.toLowerCase(), word]),
);

/** "weekly-seo-report" becomes "Weekly SEO report". Names that are already written for people stay as they are. */
export function plainName(name: string): string {
  const text = name.trim();
  if (/\s/.test(text) && /\p{Lu}/u.test(text)) return text;
  const words = text
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => SPELLING.get(word.toLowerCase()) ?? word);
  const line = words.join(' ');
  return SPELLING.has(words[0]?.toLowerCase() ?? '') ? line : line.charAt(0).toUpperCase() + line.slice(1);
}

export interface SkillText {
  /** One short line for a list. */
  line: string;
  /** What the skill does, one sentence each. */
  does: string[];
  /** When to reach for it. */
  goodFor: string[];
  notFor: string[];
}

const USE = '(?:(?:you )?(?:must|should|always|proactively) )?(?:use|load|invoke|activate|apply|run|call|trigger)(?:d|s)?(?: (?:this skill|this|it|proactively))?';
const WHEN = '(when(?:ever)?|if|any ?time|for|to|before|after|at|during|while)';
/** "Use when", "Load this skill whenever", "This skill should be used for", "When the user asks". */
const TRIGGER = new RegExp(`^(?:also )?(?:${USE}|(?:this|the) skill (?:should|must|can|is|will)(?: be)?(?: used)?) ${WHEN}\\b[:,]?\\s*|^(when(?:ever)?)(?= (?:claude|the user|a user|users|someone|asked)\\b)\\s*`, 'i');
const NOT = /^(?:not (?:for|when|to be used)|do not (?:use|load)|don['’]t (?:use|load)|never use|skip (?:this|it|if|when)|avoid)\b/i;
/** Lists of words for the machine, with nothing in them for people. */
const NOISE = /^(?:also )?(?:triggers?|trigger (?:words|phrases)|keywords?|activates?|examples?)\b(?!.*\b(?:email|campaign)s?\b)/i;
const ABBREVIATION = /(?:^|[\s(])(?:e\.g|i\.e|vs|approx|incl|cf|no|art|dr|mr|mrs|ms)\.$/i;

const FILE = String.raw`[\w./-]+\.(?:py|sh|mjs|js|ts|rb)\b`;
const COMMAND = String.raw`\/[a-z][\w:-]*`;

function sentences(text: string): string[] {
  const parts: string[] = [];
  for (const part of text.split(/(?<=[.!?。！？])\s+(?=[\p{Lu}\p{N}/'"“‘(])/u)) {
    if (ABBREVIATION.test(parts.at(-1) ?? '')) parts[parts.length - 1] += ` ${part}`;
    else parts.push(part);
  }
  return parts;
}

/** Takes out script names, commands, example phrases and Markdown marks. */
function withoutMachinery(text: string): string {
  return text
    .replace(/\s*\((?=[^()]*(?:(?:^|[\s(,])['"‘“][^'"’”()]+['"’”]))[^()]*\)/g, '')
    .replace(new RegExp(String.raw`\s*\((?:${COMMAND}|[^()]*${FILE})[^()]*\)`, 'g'), '')
    .replace(new RegExp(String.raw`(?:\s*(?:,|\b(?:and|or|with|via|using|through|by|from|in|plus|runs?))\s*)*\s*${FILE}`, 'gi'), '')
    .replace(new RegExp(String.raw`(^|\s)${COMMAND}(?:\s*,)?\s+(?:or|and)\s+`, 'g'), '$1')
    .replace(new RegExp(String.raw`(?:\s*,)?(?:\s+(?:or|and|with|via))?(?:^|\s+)${COMMAND}(?=[\s,.;]|$)`, 'g'), '')
    .replace(/[`*]+/g, '')
    .replace(/\s+([,;:]|\.(?=\s|$))/g, '$1')
    .replace(/([,;:])(?=[.;])/g, '')
    .trim();
}

const SAYS = new Map([['is', 'are'], ['has', 'have'], ['does', 'do'], ['goes', 'go'], ['tries', 'try']]);
const VERBS = 'is|has|does|goes|tries|asks|wants|needs|says|shares|mentions|gives|provides|describes|uploads|pastes|reports|requests|thinks|sees|speaks|writes|types|unloads|starts|sends|works|feels|brings|looks|points|names|calls';

/** "the user wants" becomes "you want". */
const toYou = (text: string): string =>
  text
    .replace(new RegExp(`\\b(?:the|a) user (${VERBS})\\b([^.;]*)`, 'gi'), (_, verb: string, rest: string) => {
      const plain = (word: string): string => SAYS.get(word.toLowerCase()) ?? word.replace(/s$/, '');
      return `you ${plain(verb)}${rest.replace(new RegExp(`(\\b(?:and|or),? |, )(${VERBS})\\b`, 'g'), (_match, before: string, next: string) => before + plain(next))}`;
    })
    .replace(/\bthe user['’]s\b/gi, 'your')
    .replace(/\bthe user(?=[.,;)]|$| (?:to|for|about|on|in|with|who|and|or|relentlessly)\b)/gi, 'you');

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const plainEnd = (text: string): string => text.replace(/[\s.,;:]+$/, '');

/** "Use when asked to draft a contract" becomes "Draft a contract". */
function goodFor(sentence: string): string | null {
  const match = TRIGGER.exec(sentence);
  if (!match) return null;
  const word = (match[1] ?? match[2] ?? 'when').toLowerCase();
  let rest = toYou(plainEnd(sentence.slice(match[0].length))).replace(/^to (?=[a-z])/, '');
  const asked = /^(?:(?:you|users?|someone|claude) )?(?:(?:is |are )?asked|asks?|wants?|needs?|would like)(?: (?:you|claude))?(?: (?:to|for|about|help (?:to|with)))?(?=\s)/i.exec(rest);
  if (asked) rest = rest.slice(asked[0].length).trim();
  else if (/^(?:when|if|any)/.test(word) && !/^[a-z][a-z-]*ing\b/.test(rest)) rest = `when ${rest}`;
  else if (/^(?:before|after|at|during|while)$/.test(word)) rest = `${word} ${rest}`;
  // What is left when the sentence held nothing but example phrases.
  if (rest.split(/\s+/).length < 2 || /^(?:when )?(?:asked|you say|you mention)?\s*(?:['"‘“]|or\b|$)/i.test(rest)) return null;
  return capital(rest);
}

const LONGEST = 150;

function shorten(text: string): string {
  if (text.length <= LONGEST) return text;
  const cut = text.slice(0, LONGEST);
  const end = Math.max(cut.lastIndexOf(', '), cut.lastIndexOf('; '), cut.lastIndexOf(' ('), cut.lastIndexOf(': '));
  return `${plainEnd(cut.slice(0, end > LONGEST * 0.5 ? end : cut.lastIndexOf(' ')))}…`;
}

/** Sorts the sentences of a description into what it does, when to use it and when not to. */
export function readDescription(description: string): SkillText {
  const text = description
    .replace(/<example[\s\S]*/i, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const result: SkillText = { line: '', does: [], goodFor: [], notFor: [] };
  for (const sentence of sentences(text)) {
    const clean = withoutMachinery(sentence);
    if (NOT.test(clean)) result.notFor.push(capital(plainEnd(clean.replace(/^not (?:for|when)\s+/i, ''))));
    else if (NOISE.test(clean)) continue;
    else if (TRIGGER.test(clean)) {
      const phrase = goodFor(clean);
      if (phrase) result.goodFor.push(phrase);
    } else if (clean.split(/\s+/).length > 2) result.does.push(capital(plainEnd(toYou(clean))));
  }
  // The first sentence says it best, unless it only makes sense after the one before it.
  const lone = result.does.find((sentence) => !/^(?:\w+ ){1,2}(?:it|them|one|this|these)\b/i.test(sentence));
  const startsWithUse = TRIGGER.test(text);
  const line = (startsWithUse ? (result.goodFor.find((phrase) => !/^When you (?:say|mention)\b/.test(phrase)) ?? lone) : (lone ?? result.goodFor[0])) ?? result.does[0] ?? result.goodFor[0];
  result.line = shorten(line ?? plainEnd(withoutMachinery(text)));
  return result;
}

/** One clean line for a list, without "Use when", trigger words and script names. */
export const shortDescription = (description: string): string => readDescription(description).line;
