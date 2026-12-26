import type { Area, AreaId } from '../../shared/types.ts';
import { DEFAULT_AREAS } from '../../shared/areas.ts';

/**
 * Words that point to one of the areas a company starts with. A trailing star matches any ending.
 * Order and case do not matter, and a word may stand in more than one list.
 */
const WORDS: Record<AreaId, string> = {
  strategy: `pricing tier*, strategic, strategist, company strategy, business strategy, strategy research, pricing, price increase, okr*, vision, board*, fundrais*, pitch deck, investor*, valuation, acquisition, m&a, merger*, due diligence, diligence, pivot*, ceo, founder*,
    chief of staff, executive*, decision*, scenario*, pre-mortem, premortem, stress-test*, assumptions, business model, business plan, market entry, expansion, expand*, new country, competitive intel*, competitive landscape,
    company-wide, c-suite, leadership team, alignment, advisor, down round, positioning statement, naming a company, company name, business name, roast, idea, company health, whole-company, org health, startup*, market size, market siz*, post-mortem, postmortem, plan built on, missed quarter, stress test, big bet*, market-first, operating system for the company, how the company runs, accountability chart, scorecard, quarterly rocks, meeting rhythm`,
  product: `product, feature request*, backlog, user stor*, roadmap*, prd*, spec, discovery, rice, personas, persona, journey map*, usability, user research, ux research*, ux, feature adoption, activation, onboarding, wireframe*, prototype*, prototyping,
    design system*, design tokens, epics, sprint*, scrum, agile, jtbd, jobs to be done, mvp, experiment*, retention analysis, first-run, paywall, human interface guidelines, interface guidelines, product manage*, product research, product strateg*, product vision, product idea*, app ui, activation rate, upgrade modal, participants, a/b test*, ab test*, a/b, split test*, multivariate test*, accessibility, wcag`,
  engineering: `code, coding, codebase*, software, api, apis, backend, frontend, front-end, fullstack, developer*, engineer*, architecture, database*, sql, schema, schemas, migration*, devops, deploy*, ci/cd, ci, pipeline as code, docker*, kubernetes, helm,
    terraform, infrastructure, cloud, aws, gcp, azure, serverless, monorepo*, repo, repos, repository, git, github, pull request*, pr, bug, bugs, debug*, refactor*, test*, unit test*, e2e, playwright, selenium, qa, tdd, regression*, coverage, typescript, javascript, python, react, node, c++, rust, go,
    swift, xcode, android, ios, mobile app, app store connect, threat*, vulnerabilit*, penetration, pentest*, exploit*, attack*, secrets, security review, owasp, incident*, observability, slo, slos, sli, monitoring, alerts, runbook*, on-call, performance, latency, memory leak,
    llm, llms, rag, prompt injection, embeddings, machine learning, ml, model evaluation, mlops, computer vision, reinforcement learning, agent, agents, sub-agent*, multi-agent, mcp, tool calls, worktree*, scaffold*, snowflake, dbt, etl, data pipeline*, webhook*, stripe, scraper, scraping, dependenc*, dependency audit*, tech debt,
    tech stack, framework*, library, compile*, iot, firmware, embedded, css, html, tailwind, component*, readme, changelog*, release*, feature flag*, cto, localization, i18n, translation files, browser game*, sprite*, game dev*, architect*, package*, npm, html email*, transactional email*, technical change*, red team, data quality, branch, branches, merge, plugin*, diff*, missing values, outliers, coding agent*, accessibility, wcag, a11y, commit, commits, application security, secops, cve, hardening, claude code, networking code, vp engineering, vpe, eng manager, eng hiring, delivery throughput, claude.md, subagent*`,
  marketing: `marketing, market a, seo, content, copy, copywriting, blog*, article*, newsletter*, social media, social, linkedin, instagram, tiktok, twitter, youtube seo, reddit, facebook, ad, ads, advert*, campaign*, brand*, landing page*, conversion*, cro, funnel*, launch*, growth, popup*, headline*, hook*, tone of voice, brand voice,
    positioning, go-to-market, gtm, icp, demand gen*, paid acquisition, email sequence*, drip, opt-in, webinar*, influencer*, press, pr outreach, publicity, search ranking*, rank, ranking*, serp, keyword*, backlink*, schema markup, rich-result*, structured-data, structured data, ai search, ai overview*, citations by ai, app store listing, app store optimi*,
    video script*, video, shot, storyboard, creative*, referral*, affiliate*, ambassador*, followers, engagement rate, visitors, signup flow, sign-up flow, utm, ga4, google analytics, tag manager, google business profile, maps ranking, internal linking, sounds like ai, humaniz*, comparison page*, alternatives page*, alternative page*, competitor alternatives, orphan pages, url structure, marketing asset*, perplexity, answer engine*, ai answers, cited by, site structure, site architecture, free tool*, free calculator, hero section*, landing, a/b test*, ab test*, a/b, conversion rate*`,
  sales: `sales, selling, seller*, deal*, prospect*, lead qualification, qualif*, crm, cold email*, cold outreach, outreach, outbound, sdr, proposal*, rfp, rfq, rfi, quota*, revenue, win rate, close rate, pre-sales, proof of concept, demo call*, objection*, negotiat*, discount*, partner*, reseller*, account plan*, account manage*,
    customer success, customer health, customer, customers, renewal*, upsell*, cross-sell*, churn, nrr, support ticket*, customer support, help desk, helpdesk, first response, support queue, battlecard*, commercial, pipeline coverage, forecast accuracy, bookings, commission*, freelance*, statement of work, business growth, support operations, support ops, customer support operations, sla attainment, ticket*, channel mix, cost to serve, channel economics, direct vs partner, go-to-market motion`,
  operations: `operation*, ops, process*, sop, sops, procurement, vendor*, supplier*, purchas*, finance, financial*, accounting, bookkeeping, budget*, cash flow, runway, burn, invoice*, tax*, month-end, quarter-end, payroll, cfo, coo, dcf, balance sheet, expense*, spend, spending, legal, contract*, nda, dpa, terms of service, privacy polic*,
    compliance, complian*, gdpr, dsgvo, hipaa, soc 2, iso, iso 27001, iso 13485, iso 14971, iso 42001, isms, qms, capa, mdr, fda, 510(k), regulat*, audit*, certification*, statement of applicability, nonconformit*, risk register*, quality management, quality objectives, document control, ai act, nis2, dora, cra, cmmc, license*,
    google workspace, microsoft 365, office 365, tenant, atlassian, jira, confluence, workflow*, automation*, inbox, triage, email triage, meeting*, agenda*, calendar, weekly review, time-block*, capacity, headcount plan*, change management, patent*, grant*, access review*, offboarding, risk management, risk analysis, risk control*, hazard*, fmea, medical device*, documentation control, quality documentation, quality manager, quality polic*, private deal*, preferred equity, private credit, stock analysis, listed stock, dividend*, investment*, investing, company registration, documents, spreadsheets, capital expense*, capex, payback, equipment, property, worth buying, lease*, insurance, cyber resilience, ce marking, conformity`,
  people: `hiring, hire, hires, recruit*, candidate*, job description*, job post*, interviewer*, interview loop, hiring loop, scorecards for interviews, competency, culture, values, people strategy, hr, human resources, chro, compensation, comp bands, salary, salaries, leveling, performance review*, one-on-one*, 1:1*, feedback conversation*,
    team communication*, internal comm*, internally, all-hands, layoff*, reorg*, org design, org chart, onboarding new hires, new hire*, employee*, employer brand, burnout, burning out, delegat*, coaching, coach, mentor*, teammates, contacts, advisor network, staff, engagement survey*, learning path, difficult conversation*`,
  knowledge: `research, literature, litreview, paper, papers, book, books, article or book, summar*, notes, note-taking, second brain, obsidian, notion, knowledge, knowledge base, wiki, learn, learning, learned, study, studying, course, syllabus, flashcard*, lecture*, reading, readings, sources, source, citation*, fact-check*, claims, evidence,
    transcript*, youtube, podcast*, notebooklm, notebooks, curriculum, language learning, handoff, remember, memory, capture, brain dump, ideas out of your head, retrospective, lessons, statistic*, dataset, survey sample*, sample size, trends, dossier, explain, tutorial*, deep dive, what people are saying, deep reinforcement, research request*, clinical research, clinical study`,
};

/** Splits "CI/CD pipeline" into "ci", "cd" and "pipeline". */
const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+\+*/gu) ?? [];

interface Term {
  area: AreaId;
  words: string[];
  /** The last word may go on: "agenda*" also finds "agendas". */
  open: boolean;
}

/** Terms by their first word, or by its beginning when it may go on. */
class Terms {
  #whole = new Map<string, Term[]>();
  #stems = new Map<string, Term[]>();

  add(area: AreaId, list: string[]): void {
    for (const entry of list) {
      const words = wordsOf(entry);
      if (!words.length) continue;
      const open = entry.trim().endsWith('*');
      const place = open && words.length === 1 ? this.#stems : this.#whole;
      const terms = place.get(words[0]!) ?? [];
      place.set(words[0]!, [...terms, { area, words, open }]);
    }
  }

  /** Every term in the text, each one once. */
  in(text: string): Set<Term> {
    const found = new Set<Term>();
    const words = wordsOf(text);
    words.forEach((word, at) => {
      for (const term of this.#whole.get(word) ?? []) {
        const last = term.words.length - 1;
        const fits = term.words.every((part, i) => (i === last && term.open ? words[at + i]?.startsWith(part) : words[at + i] === part));
        if (fits) found.add(term);
      }
      for (let end = 2; end <= word.length; end++) for (const term of this.#stems.get(word.slice(0, end)) ?? []) found.add(term);
    });
    return found;
  }
}

/** Words that say nothing about the subject. */
const EMPTY = new Set('about after and are for from have how into its keep keeps other our people running that the them there these they things this through use what when where which who why with work works year your'.split(' '));

/** What makes a founder's own area special: its name and the longer words of its purpose. */
const ownWords = ({ name, purpose }: Pick<Area, 'name' | 'purpose'>): string[] =>
  [name, ...purpose.split(/[^\p{L}\p{N}-]+/u)].filter((word) => word.length > 3 && !EMPTY.has(word.toLowerCase())).map((word) => `${word.replace(/(?:ies|s|y)$/i, '')}*`);

const IN_NAME = 3;
const ENOUGH = 2;
/** The best area must lead by this part of its score, otherwise the skill stays unsorted. */
const LEAD = 0.12;

export interface Sorted {
  area: AreaId | null;
  /** Points for every area, for tests and for finding out why. */
  points: Record<AreaId, number>;
}

/** Sorts skills into areas by counting words. Unclear ones get no area. */
export function makeSorter(areas: readonly Area[]): (skill: { name: string; description: string }) => Sorted {
  const terms = new Terms();
  for (const area of areas) {
    const usual = DEFAULT_AREAS.find((one) => one.id === area.id);
    terms.add(area.id, WORDS[area.id]?.split(',') ?? []);
    if (!usual || usual.name !== area.name || usual.purpose !== area.purpose) terms.add(area.id, ownWords(area));
  }

  return ({ name, description }) => {
    // "Not for legal advice" is not about legal advice.
    const text = description
      .split(/(?<=[.!?])\s+/)
      .filter((sentence) => !/^(?:not|do not|don['’]t|never|skip)\b/i.test(sentence))
      .join(' ');
    const points: Record<AreaId, number> = Object.fromEntries(areas.map(({ id }) => [id, 0]));
    for (const { area } of terms.in(name)) points[area]! += IN_NAME;
    for (const { area } of terms.in(text)) points[area]! += 1;
    const [best, second] = Object.entries(points).sort((a, b) => b[1] - a[1]);
    const clear = best && best[1] >= ENOUGH && best[1] - (second?.[1] ?? 0) > best[1] * LEAD;
    return { area: clear ? best[0] : null, points };
  };
}
