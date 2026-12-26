import type { AreaId, NoteMeta, NotePath, Settings } from './types.ts';
import { dayOf, isOfType, textOf } from './records.ts';

/** 1 is small, 3 is serious. */
export type Severity = 1 | 2 | 3;
export type DefectStatus = 'open' | 'fixing' | 'solved';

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
