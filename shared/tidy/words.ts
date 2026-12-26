import { fold } from '../fuzzy.ts';

/** Words that say nothing about where a note belongs. */
const COMMON = new Set(
  (
    'about above after again all almost also always and another any are around back because been before being below better between both but came can cannot come could day did does doing done down during each else even ever every ' +
    'far few find first for forget from full get gets getting give goes going good got had has have having her here him his how into its just keep kind know last later least less let like little long look looking lot made make making many ' +
    'may maybe might more most much must near need needs never new next nice nobody not note nothing now off old once one only onto other our out over own part per please put quite rather re read really right run said same say says see seems ' +
    'send set she should show since some someone something soon still such sure take takes tell than thank that the their them then there these they thing things think this those thought three through time today todo together tomorrow too ' +
    'tried try turn two under until upon use used very via want wants was way week well went were what when where whether which while who whole why will with without word work works would write wrote yes yesterday yet you your'
  ).split(' '),
);

/** Two letters that do mean something at work. */
const SHORT = new Set(['ad', 'ai', 'cv', 'hr', 'pr', 'qa', 'ui', 'ux', 'vc']);

/** Brings simple plurals together: "invoices" and "invoice", "companies" and "company". */
export function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && /(?:ss|sh|ch|x|z)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !/(?:ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

/** The telling words of a text: the form to compare, and the form people wrote. */
export function wordsOf(text: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const [written] of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const word = fold(written);
    if ((word.length < 3 && !SHORT.has(word)) || COMMON.has(word) || /^\d+$/.test(word)) continue;
    const key = stem(word);
    if (!found.has(key)) found.set(key, written);
  }
  return found;
}

/**
 * A head start for the usual areas of a company and of a private life, so suggestions work before there are notes to learn from.
 * Real notes soon weigh more than these lists.
 */
export const USUAL_WORDS: Record<string, string> = {
  strategy:
    'goal objective okr vision mission strategy strategic price pricing fundraising fundraise raise round seed valuation pitch deck decision decide competitor competition moat risk quarter annual priority bet focus pivot board plan',
  product:
    'feature roadmap spec onboarding feedback user ux ui design wireframe prototype mockup beta usability flow screen button page app mobile mvp persona request shortcut setting dashboard widget release confusing',
  engineering:
    'bug api server database deploy deployment code refactor architecture login auth crash backup test latency performance endpoint migration backend frontend infrastructure security repo github docker cache stack typescript python sensor firmware outage timeout logs error',
  marketing:
    'launch blog newsletter podcast seo campaign content brand positioning landing social linkedin twitter ad advert audience press webinar copy tagline headline conversion channel community video logo website story journalist poster',
  sales:
    'customer lead deal proposal demo pipeline prospect quote renewal churn support client crm objection discount upsell buyer order trial complaint refund ticket reseller',
  operations:
    'invoice contract legal lawyer tax bank accountant accounting budget expense runway insurance vendor supplier subscription privacy gdpr policy payroll payment receipt office compliance vat bookkeeping cost process clause nda trademark finance money burn permit',
  people:
    'hire hiring candidate interview team salary advisor investor cofounder job role recruiter freelancer contractor intro culture vacation holiday cv mentor birthday colleague apprentice onboard contact referee',
  knowledge:
    'book article reading research learn learned lesson course framework paper study summary glossary guide market trend statistic essay reference definition method insight history explain',
  projects:
    'project renovate renovation build organise deadline finish party',
  ideas:
    'idea wish dream someday invent imagine gift try hobby maybe',
  health:
    'doctor dentist medicine pill prescription appointment sleep sport run running gym yoga diet food allergy vaccine symptom pain weight therapy blood physio glasses',
  learning:
    'book course lesson learn learned language grammar practise practice exam study article podcast read reading skill piano guitar class teacher vocabulary',
  family:
    'birthday mum mom dad mother father parent sister brother grandma grandpa child kid daughter son friend wedding present gift visit dinner school anniversary aunt uncle cousin',
  money:
    'bill rent mortgage saving savings bank insurance tax salary budget loan debt pension subscription card payment invoice expense refund fund',
  home:
    'kitchen bathroom garden plant repair plumber electrician landlord neighbour furniture boiler heating cleaning laundry cat dog car garage key lamp paint roof window tap',
  travel:
    'trip flight train hotel passport visa luggage pack packing booking ticket itinerary holiday vacation airport beach museum hostel',
};
