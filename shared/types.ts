import type { City, FeedId } from './outside.ts';
import type { Setup } from './talk/fast.ts';

/**
 * Types shared by the server and the browser.
 * Paths are always relative to the vault, use "/" and, for notes, end in ".md".
 */
export type NotePath = string;
export type AreaId = string;

export type BrainRegion =
  | 'frontal-left'
  | 'frontal-right'
  | 'parietal-left'
  | 'parietal-right'
  | 'temporal-left'
  | 'temporal-right'
  | 'occipital-left'
  | 'occipital-right'
  /** Skills live here: practised, automatic work. */
  | 'cerebellum'
  /** The inbox, daily notes and anything unsorted: everything arrives here first. */
  | 'brainstem';

/** One part of the company. It is a top-level folder on disk and a lobe of the brain on screen. */
export interface Area {
  id: AreaId;
  name: string;
  folder: string;
  region: BrainRegion;
  /** Step in the eight-colour area palette (0-7). The theme decides the actual colour. */
  hue: number;
  /** One line that says what belongs here. Used for sorting suggestions and shown in the UI. */
  purpose: string;
}

export interface LinkRef {
  /** Target exactly as written, without heading or alias: "Pricing" or "Sales/Pricing". */
  target: string;
  heading: string | null;
  alias: string | null;
  /** True for ![[embeds]]. */
  embed: boolean;
  /** "wiki" for [[links]], "md" for [text](file.md). */
  kind: 'wiki' | 'md';
  /** 1-based line in the file. */
  line: number;
}

export interface Task {
  /** `${path}:${line}`. Changes when the line moves, so never store it. */
  id: string;
  path: NotePath;
  /** 1-based line in the file. */
  line: number;
  /** Text without the checkbox and without date or priority markers. */
  text: string;
  done: boolean;
  /** YYYY-MM-DD */
  due: string | null;
  /** YYYY-MM-DD */
  doneOn: string | null;
  high: boolean;
}

export interface Heading {
  level: number;
  text: string;
  line: number;
}

/** One line of a list in a routine. `shared/routines.ts` reads what it says. */
export interface RoutineLine {
  /** 1-based line in the file. */
  line: number;
  /** Without the mark of the list. */
  text: string;
  /** The heading it stands under, or "". */
  part: string;
}

export interface NoteMeta {
  path: NotePath;
  /** File name without ".md". This is what people link to. */
  title: string;
  /** Folder part of the path, "" for the top level. */
  folder: string;
  /** Area that owns the note, or null for the inbox, daily notes and unsorted folders. */
  area: AreaId | null;
  tags: string[];
  aliases: string[];
  links: LinkRef[];
  tasks: Task[];
  headings: Heading[];
  /** First readable sentence or two, without Markdown marks. */
  excerpt: string;
  words: number;
  /** Set when the file holds nothing at all. A note with only code has no words, but it is not blank. */
  blank?: true;
  /** Milliseconds since 1970. */
  created: number;
  modified: number;
  /** YAML front matter as plain data. */
  props: Record<string, unknown>;
  /** The steps of a note with `type: routine`. */
  routine?: RoutineLine[];
  /** The lines of a note that keeps a list: expenses, training or meals. */
  entries?: RoutineLine[];
  /** Set when the front matter could not be read. */
  propsError: string | null;
  /** Hash of the file. Send it back when saving so nobody's edits get lost. */
  rev: string;
}

/** Another profile of Chrome, which has sign-ins of its own. */
export interface ChromeProfile {
  /** What somebody calls it: "school". */
  name: string;
  /** The folder Chrome keeps it in: "Default" or "Profile 2". */
  folder: string;
}

export interface MailAccount {
  /** What somebody calls it: "school". */
  name: string;
  address: string;
  at: 'gmail' | 'outlook';
}

export interface NoteFile {
  meta: NoteMeta;
  content: string;
}

export type Theme = 'dark' | 'light' | 'system';

export interface Settings {
  version: 1;
  /** Company name, shown at the top of the sidebar. */
  name: string;
  theme: Theme;
  areas: Area[];
  folders: { inbox: string; daily: string; templates: string; files: string };
  /** `showDefects` colours an area red by what is wrong in it. */
  brain: { spin: boolean; labels: 'none' | 'few' | 'all'; showSkills: boolean; showDefects: boolean };
  editor: { spellcheck: boolean; wide: boolean };
  /** Days of warning before a payment. A subscription can have its own number. */
  reminders: { days: number };
  /** Remote images can reveal when you open a note, so they are off by default. */
  remoteImages: boolean;
  skills: {
    /** Empty means Claude Code's own default model. */
    model: string;
    starred: string[];
    /** Skill id to area id, for skills the sorter put in the wrong place. */
    areas: Record<string, AreaId>;
  };
  talk: {
    /** Mailboxes that Atlas may look into when they are named. No passwords: Chrome is signed in there. */
    accounts: MailAccount[];
    chrome: ChromeProfile[];
    /** A quick and cheap one, because an answer should come at once. Empty means Claude Code's own default model. */
    model: string;
    /** Times such as "07:30" at which Atlas asks about the day. Null means never, and so it begins. */
    morning: string | null;
    evening: string | null;
    /** What a few words of one's own open together. */
    setups: Setup[];
    /** For the weather. Null asks nobody for it. */
    city: City | null;
    /** Where the headlines of the morning come from. */
    news: FeedId[];
  };
}

/** Business and private life each get a folder of their own, and only one is open at a time. */
export type WorkspaceKind = 'business' | 'personal';

/** One entry in the list of this computer. */
export interface WorkspaceInfo {
  id: string;
  name: string;
  kind: WorkspaceKind;
  /** Folder on this computer, for display. */
  path: string;
  /** The folder is not there right now, such as on a drive that is not connected. */
  missing: boolean;
}

export interface VaultInfo {
  name: string;
  /** Folder on this computer, for display. */
  path: string;
  version: string;
  /** True the first time this vault is opened. */
  firstRun: boolean;
  demo: boolean;
  /** Id of the open workspace. Every request says which one it was made for. */
  workspace: string;
  kind: WorkspaceKind;
}

export interface Bootstrap {
  vault: VaultInfo;
  settings: Settings;
  notes: NoteMeta[];
  folders: string[];
}

/* ---------- First start ---------- */

/** One of the notes a new workspace can begin with. */
export interface StarterNote {
  path: NotePath;
  /** Default area it belongs to, or null for notes every workspace gets. */
  area: AreaId | null;
  /** Notes it links to. */
  links: NotePath[];
}

export interface SetupRequest {
  /** Company name. Empty keeps the default. */
  name: string;
  /** The default areas to keep, with the names the founder gave them. */
  areas: { id: AreaId; name: string }[];
  /** False creates only the folders. */
  starter: boolean;
}

/* ---------- Search ---------- */

export interface SearchSnippet {
  line: number;
  text: string;
  /** Matches inside `text` as [start, end) pairs. */
  ranges: [number, number][];
}

export interface SearchHit {
  path: NotePath;
  title: string;
  area: AreaId | null;
  score: number;
  /** Matches inside the title. */
  titleRanges: [number, number][];
  snippets: SearchSnippet[];
}

export interface SearchResult {
  query: string;
  total: number;
  hits: SearchHit[];
}

/* ---------- Skills and runs ---------- */

export interface SkillMeta {
  /** Unique: "pricing-strategy", or "plugin:skill" for skills that come from a plugin. */
  id: string;
  name: string;
  description: string;
  source: 'personal' | 'plugin' | 'vault';
  plugin: string | null;
  area: AreaId | null;
  /** The skill ships scripts. Atlas never runs them; it only reads. */
  hasScripts: boolean;
}

export interface SkillFile {
  meta: SkillMeta;
  content: string;
  /** Other files in the skill's folder, relative to it. */
  files: string[];
}

export interface ClaudeStatus {
  found: boolean;
  version: string | null;
  /** Plain-language reason when it cannot be used. */
  problem: string | null;
}

/** "new" writes a new note, "edit" rewrites the chosen one. Both wait for approval. */
export type RunMode = 'new' | 'edit';

export type RunStatus =
  | 'queued'
  | 'running'
  /** Finished. The draft is waiting for a yes or a no. */
  | 'waiting'
  | 'approved'
  | 'rejected'
  | 'failed'
  | 'stopped';

export interface RunRequest {
  /** Empty when Atlas itself asks, without a skill. */
  skillId: string;
  notePath: NotePath | null;
  instruction: string;
  mode: RunMode;
  /** What to do without a skill. Atlas has instructions of its own for these. */
  ask?: AskRequest | null;
}

/** Where notes can come from. Each is off until somebody switches it on, for one workspace. */
export type SourceId = 'notion' | 'drive';

/** What the settings show about the sources of the open workspace. */
export interface SourceInfo {
  on: boolean;
  /** Pages or files that were read so far. */
  read: number;
  /** For Google Drive: the address of the one folder that may be read. */
  folder: string | null;
}

/** One page or file, summed up. */
export interface LearnedNote extends Draft {
  /** What the source calls it. */
  id: string;
  /** Address of the original. */
  url: string;
  /** Only its beginning was read, because it is very long. */
  cut: boolean;
  /** Where it was saved, after a yes. */
  savedPath: NotePath | null;
}

/** Reading a source, and what came of it so far. */
export interface Learning {
  source: SourceId;
  /** At most this many pages in one go. */
  most: number;
  /** What the source holds, as far as it could be listed. */
  found: number;
  /** How many of them are new, changed, or were not looked at for long. */
  todo: number;
  /** How many were looked at, also those without a change. */
  read: number;
  /** How many had not changed. */
  same: number;
  /** Titles of what could not be read or summed up. */
  failed: string[];
  notes: LearnedNote[];
  /** Why it ended early. */
  problem: string | null;
}

/** Plan the marketing of a week or a month, fill in what is open in a note, or answer a question. */
export type AskKind = 'week' | 'month' | 'fill' | 'question';

/** What Claude gets to read: these notes, or one area, or everything when both are empty. */
export interface AskScope {
  area: AreaId | null;
  notes: NotePath[];
}

export interface AskRequest {
  kind: AskKind;
  scope: AskScope;
  /** Uses the large model instead of the small one. */
  strong: boolean;
  /** For a plan: its first day, as YYYY-MM-DD. */
  start?: string | null;
  /** For a plan: how many hours a week there are for it. */
  hours?: number | null;
  /** For a plan: take along what the last one left undone. */
  carry?: boolean;
}

/** The same after the server has checked it. */
export interface Ask extends Required<Omit<AskRequest, 'carry'>> {
  /** What the last plan left undone. */
  carried: TaskLine[];
}

/** A task line exactly as it stands in a note. */
export interface TaskLine {
  path: NotePath;
  line: string;
}

/** A note with something open in it: questions without an answer, or the steps of a playbook. */
export interface OpenNote {
  path: NotePath;
  playbook: boolean;
  /** How many parts are open, and the first of them in the words of the note. */
  open: number;
  first: string[];
}

export interface Draft {
  title: string;
  /** What Claude did, in a sentence or two. */
  summary: string;
  /** Full Markdown of the note as it would be saved. */
  content: string;
  /** Where it would be saved. The founder can change it before approving. */
  path: NotePath;
  /** For edits: the note as it was when the run started, and its rev. */
  before: string | null;
  baseRev: string | null;
  /** For a plan: task lines of the last one that go on in this one. They are marked as moved when it is saved. */
  moves?: TaskLine[];
}

export interface RunStep {
  at: number;
  text: string;
}

export interface Run extends Omit<RunRequest, 'ask'> {
  id: string;
  ask: Ask | null;
  /** Set when the run reads a source. Then it has many notes instead of one draft. */
  learn?: Learning | null;
  skillName: string;
  status: RunStatus;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  /** When the founder said yes or no. */
  decidedAt: number | null;
  costUsd: number | null;
  error: string | null;
  steps: RunStep[];
  draft: Draft | null;
  /** Where the approved draft was saved. */
  savedPath: NotePath | null;
  /** Run this one improves on, after "Ask for changes". */
  revises: string | null;
}

/* ---------- Plugins ---------- */

/** What a plugin may do beyond adding commands and a page. "write" includes "read". */
export type PluginRight = 'read' | 'write';

export interface PluginInfo {
  /** Also the name of its folder. */
  id: string;
  name: string;
  version: string;
  description: string;
  author: string | null;
  /** What it asks for in its manifest. */
  may: PluginRight[];
  /** Hash of its files. It is part of the consent, so a changed plugin has to be switched on again. */
  rev: string;
  /** Switched on for this folder on this computer, and not changed since. */
  enabled: boolean;
  /** It was on, and then its files changed. */
  changed: boolean;
  /** Reason the plugin cannot be used, in plain language. */
  problem: string | null;
}

export type PluginExample = Pick<PluginInfo, 'id' | 'name' | 'description'>;

/* ---------- The phone ---------- */

/** Reminders that Atlas puts into the Reminders app of the Mac, for the open workspace. */
export interface PhoneReminders {
  /** False in a browser: only the Mac app can write reminders. */
  able: boolean;
  on: boolean;
  /** Dated tasks as well as subscriptions. */
  tasks: boolean;
  /** Steps of a routine, at their own times. */
  routine: boolean;
  /** Events, when they begin. */
  events: boolean;
  /** Time of day to ring, as HH:MM. */
  time: string;
  /** How many there are for the next weeks. */
  count: number;
  /** Name of the list in the Reminders app. */
  list: string;
  /** The account that holds the list, such as "iCloud". Null until Atlas has looked. */
  account: string | null;
  /** When the list was last right, in milliseconds since 1970. */
  checkedAt: number | null;
  /** What went wrong, in plain words. */
  problem: string | null;
}

/** A phone that may open Atlas over the Wi-Fi. */
export interface PhoneDevice {
  id: string;
  name: string;
  /** Id of the only workspace it may see. */
  workspace: string;
  added: number;
  seen: number;
}

/** The way in for phones in the same network. */
export interface PhoneAccess {
  on: boolean;
  /** Address to open on the phone, such as "https://192.168.1.20:4337". Null while phones cannot come in. */
  home: string | null;
  /** SHA-256 of the certificate, to compare with what the phone shows. */
  fingerprint: string | null;
  problem: string | null;
  /** While a code waits for a phone: when it ends, in milliseconds since 1970. */
  waitingUntil: number | null;
  devices: PhoneDevice[];
}

export interface PhoneStatus {
  reminders: PhoneReminders;
  access: PhoneAccess;
}

/* ---------- Live updates ---------- */

export type ServerEvent =
  | { type: 'hello' }
  | { type: 'notes'; changed: NoteMeta[]; removed: NotePath[]; folders: string[] }
  | { type: 'settings'; settings: Settings }
  | { type: 'run'; run: Run }
  | { type: 'plugins'; plugins: PluginInfo[] }
  | { type: 'workspaces'; workspaces: WorkspaceInfo[] }
  | { type: 'phone'; phone: PhoneStatus }
  /** Another workspace was opened, so this page has nothing to show any more. The last thing it hears. */
  | { type: 'closed' };

/** Every API error has this shape. `message` is written for people. */
export interface ApiError {
  error: { code: string; message: string; details?: unknown };
}

/** What comes back while Claude answers in a conversation. */
export type TalkEvent = { type: 'text'; text: string } | { type: 'problem'; text: string } | { type: 'end' };
