import type { Area, AreaId, NoteMeta, NotePath, Settings } from './types.ts';
import { dayOf, isOfType, textOf } from './records.ts';

/** 1 is small, 3 is serious. */
export type Severity = 1 | 2 | 3;
export const DEFECT_STATUS = ['open', 'fixing', 'solved'] as const;
export type DefectStatus = (typeof DEFECT_STATUS)[number];

/** Something that is wrong in an area. One note each, with `type: defect` at its top. */
export interface Defect {
  path: NotePath;
  title: string;
  area: AreaId | null;
  /** The part of the area it is about, in the founder's own words, such as "Onboarding". */
  component: string | null;
  severity: Severity;
  status: DefectStatus;
  found: string | null;
  solved: string | null;
  nextStep: string | null;
}

const TYPE = 'defect';

function severityOf(text: string | null): Severity {
  const word = (text ?? '').toLowerCase();
  if (/^(?:3|[4-9]|\d\d|high|serious|critical|big|!!!)/.test(word)) return 3;
  return /^(?:[01]\b|low|small|minor|!$)/.test(word) ? 1 : 2;
}

function statusOf(text: string | null): DefectStatus {
  const word = (text ?? '').toLowerCase();
  if (/^(?:solved|fixed|done|closed|resolved)/.test(word)) return 'solved';
  return /^(?:fixing|doing|in progress|working|started)/.test(word) ? 'fixing' : 'open';
}

/** Every defect in the notes. One can name another area than the folder it lies in. */
export function readDefects(notes: Iterable<NoteMeta>, settings: Pick<Settings, 'folders' | 'areas'>): Defect[] {
  const areas = new Map(settings.areas.flatMap(({ id, name, folder }) => [id, name, folder].map((word) => [word.toLowerCase(), id])));
  return [...notes]
    .filter((note) => isOfType(note, TYPE, settings))
    .map(({ path, title, area, props }) => ({
      path,
      title,
      area: areas.get((textOf(props, 'area') ?? '').toLowerCase()) ?? area,
      component: textOf(props, 'component'),
      severity: severityOf(textOf(props, 'severity')),
      status: statusOf(textOf(props, 'status')),
      found: dayOf(props, 'found'),
      solved: dayOf(props, 'solved'),
      nextStep: textOf(props, 'next step'),
    }));
}

export const isOpen = ({ status }: Defect): boolean => status !== 'solved';

/** The most serious first, then the one that waits the longest. */
export const worstFirst = (a: Defect, b: Defect): number => b.severity - a.severity || (a.found ?? '~').localeCompare(b.found ?? '~') || a.title.localeCompare(b.title);

export interface DefectGroup {
  area: AreaId | null;
  parts: { component: string | null; defects: Defect[] }[];
}

const worstOf = (defects: Defect[]): number => Math.max(...defects.map(({ severity }) => severity));
const byWorst = (a: Defect[], b: Defect[]): number => weightOf(b) - weightOf(a) || worstOf(b) - worstOf(a);

/** The area in the worst state first, and inside it the worst component. */
export function groupDefects(defects: Defect[]): DefectGroup[] {
  const areas = [...Map.groupBy(defects, ({ area }) => area)].sort(([, a], [, b]) => byWorst(a, b));
  return areas.map(([area, own]) => {
    // "onboarding" and "Onboarding" are one component.
    const parts = [...Map.groupBy(own, ({ component }) => component?.toLowerCase() ?? null).values()].sort(byWorst);
    return { area, parts: parts.map((list) => ({ component: list[0]!.component, defects: list.sort(worstFirst) })) };
  });
}

const WEIGHT: Record<Severity, number> = { 1: 1, 2: 2.5, 3: 5 };

/** How much is wrong, in one number. What is being fixed counts half, and what is solved not at all. */
export const weightOf = (defects: Defect[]): number => defects.reduce((sum, { severity, status }) => sum + (status === 'solved' ? 0 : WEIGHT[severity] * (status === 'fixing' ? 0.5 : 1)), 0);

/** For each area from 0 to 1. More and worse defects bring it closer to 1, and it never jumps. */
export function rednessOf(defects: Defect[]): Map<AreaId | null, number> {
  const areas = Map.groupBy(defects.filter(isOpen), ({ area }) => area);
  return new Map(Array.from(areas, ([area, own]) => [area, 1 - Math.exp(-weightOf(own) / 5)]));
}

export interface DefectLine {
  title: string;
  /** Null when the line names none. */
  area: Area | null;
  component: string | null;
  severity: Severity | null;
}

/** "Sales, Onboarding: the first mail comes too late !!!" names area, component and severity, in any part that is there. */
export function readDefectLine(text: string, areas: Area[]): DefectLine {
  const marks = /\s*(!{1,3})\s*$/.exec(text);
  const line = (marks ? text.slice(0, marks.index) : text).trim();
  const result: DefectLine = { title: line, area: null, component: null, severity: marks ? (marks[1]!.length as Severity) : null };
  const [, before = '', after = ''] = /^([^:]{1,80}):\s+(\S.*)$/.exec(line) ?? [];
  const [name = '', ...parts] = before.split(/\s*[,/>]\s*/);
  const area = areas.find((one) => [one.name, one.folder].some((word) => word.toLowerCase() === name.trim().toLowerCase()));
  // Words before a colon that are no area belong to the title.
  if (!area) return result;
  return { ...result, area, component: parts.join(', ').trim() || null, title: after };
}
