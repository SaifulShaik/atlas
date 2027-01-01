import type { UsageLog } from '../../shared/talk/usage.ts';
import type { City, Headline, Outside, Weather } from '../../shared/outside.ts';
import type { Check } from '../../shared/talk/checkup.ts';
import type { Order } from '../../shared/talk/orders.ts';
import type { JobEnd, JobEvent } from '../../shared/talk/jobs.ts';
import type {
  MailAccount,
  ApiError,
  Bootstrap,
  ClaudeStatus,
  NoteFile,
  NoteMeta,
  NotePath,
  OpenNote,
  PluginExample,
  PhoneStatus,
  PluginInfo,
  Run,
  RunRequest,
  SearchResult,
  Settings,
  SetupRequest,
  SkillFile,
  SkillMeta,
  SourceId,
  SourceInfo,
  StarterNote,
  TalkEvent,
  WorkspaceInfo,
  WorkspaceKind,
} from '../../shared/types.ts';
import { ON_PHONE } from './phone.ts';
import { ofWorkspace, WORKSPACE } from './workspace.ts';

export type Sources = Record<SourceId, SourceInfo>;

/** A failed request. `message` can be shown to people as it is. */
export class ApiFailure extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiFailure';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const messageOf = (error: unknown): string =>
  error instanceof ApiFailure ? error.message : 'Something went wrong. Try again.';

/** Told when the server has another workspace open than the one this page was made for, or does not know this phone any more. */
export const onOtherWorkspace = new Set<() => void>();

export interface RequestOptions {
  /** Sent as JSON, unless it is a Blob. */
  body?: unknown;
  signal?: AbortSignal;
  /** Lets the request finish while the page closes. */
  keepalive?: boolean;
}

export async function request<T>(method: string, path: string, { body, signal, keepalive }: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-atlas': '1', 'x-atlas-workspace': WORKSPACE };
  const isBlob = body instanceof Blob;
  if (body !== undefined && !isBlob) headers['content-type'] = 'application/json';
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      signal,
      keepalive,
      body: body === undefined ? undefined : isBlob ? body : JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiFailure(0, 'offline', ON_PHONE ? 'Your computer does not answer. Atlas must run there, and both must be in the same Wi-Fi.' : 'Atlas is not running. Start it again in the terminal, then try once more.');
  }
  if (!response.ok) await fail(response);
  return (await response.json().catch(() => null)) as T;
}

/** Turns an answer that says no into an error that says why. */
async function fail(response: Response): Promise<never> {
  const failure = ((await response.json().catch(() => null)) as ApiError | null)?.error;
  if (failure?.code === 'other_workspace' || failure?.code === 'not_connected') for (const tell of onOtherWorkspace) tell();
  throw new ApiFailure(response.status, failure?.code ?? 'unknown', failure?.message ?? 'Something went wrong. Try again.', failure?.details);
}

/** Calls `onText` with each piece of an answer that is still being written. */
export async function talk(turn: { said: string; done: string }, onText: (text: string) => void, signal: AbortSignal): Promise<void> {
  let over = false;
  await listen<TalkEvent>('/api/talk', turn, signal, (event) => {
    if (event.type === 'text') onText(event.text);
    else if (event.type === 'problem') throw new ApiFailure(0, 'claude', event.text);
    else over = true;
  });
  if (!over) throw new ApiFailure(0, 'offline', BROKE_OFF);
}

/** Claude does something in the browser. `onStep` hears what. */
export async function doJob(job: { on: 'web' | 'mac' | 'mail' | 'coach' | 'research'; hard: boolean; account?: MailAccount; alone?: boolean; yes: boolean; said: string; before: string; soFar: string; calendar: string }, onStep: (step: string) => void, signal: AbortSignal): Promise<JobEnd> {
  let end: JobEnd | null = null;
  await listen<JobEvent>('/api/talk/job', job, signal, (event) => {
    if (event.type === 'step') onStep(event.text);
    else if (event.type === 'problem') throw new ApiFailure(0, 'claude', event.text);
    else end = event;
  });
  if (!end) throw new ApiFailure(0, 'offline', BROKE_OFF);
  return end;
}

const BROKE_OFF = 'The answer broke off. Try again.';

/** Sends something and hears one event a line. */
async function listen<E>(address: string, body: object, signal: AbortSignal, onEvent: (event: E) => void): Promise<void> {
  let response: Response;
  try {
    response = await fetch(address, { method: 'POST', headers: { 'x-atlas': '1', 'x-atlas-workspace': WORKSPACE, 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ApiFailure(0, 'offline', 'Atlas is not running. Start it again, then say it once more.');
  }
  if (!response.ok || !response.body) await fail(response);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  for (;;) {
    const { done, value } = await reader.read();
    const lines = (rest + (value ?? '')).split('\n');
    rest = done ? '' : lines.pop()!;
    for (const line of lines) if (line) onEvent(JSON.parse(line) as E);
    if (done) break;
  }
}

/** Makes a vault path safe to use inside an address. */
export const encodePath = (path: string): string => path.split('/').map(encodeURIComponent).join('/');

/** Address of a picture or other file in the vault. `from` is the note that names it. */
export const fileUrl = (path: string, from?: NotePath): string => ofWorkspace(`/api/files/${encodePath(path)}${from ? `?from=${encodeURIComponent(from)}` : ''}`);

export type SettingsPatch = { [K in keyof Settings]?: Settings[K] extends unknown[] ? Settings[K] : Settings[K] extends object ? Partial<Settings[K]> : Settings[K] };

export interface TaskChange {
  done?: boolean;
  /** YYYY-MM-DD, or null to remove the date. */
  due?: string | null;
}

export const api = {
  /** Somebody is about to talk. Says whether Claude can be used. */
  talkReady: () => request<ClaudeStatus>('POST', '/api/talk/ready'),
  undoJob: (id: string) => request<{ failed: string[] }>('POST', '/api/talk/job/undo', { body: { id } }),
  /** Tokens by day. */
  talkUsage: () => request<UsageLog>('GET', '/api/talk/usage'),
  /** Weather and headlines, as far as they are switched on. */
  outside: () => request<Outside>('GET', '/api/outside'),
  weather: (city: string | null) => request<{ found: boolean; weather: Weather | null }>('POST', '/api/outside/weather', { body: { city } }),
  findCity: (name: string) => request<{ city: City | null }>('POST', '/api/outside/city', { body: { name } }),
  news: () => request<Headline[]>('POST', '/api/outside/news', { body: {} }),
  checkup: () => request<Check[]>('GET', '/api/checkup'),
  /** One answer more that needed no Claude. */
  countFree: () => request('POST', '/api/talk/free', { body: {} }),
  orders: () => request<Order[]>('GET', '/api/orders'),
  putOrders: (orders: Order[]) => request<Order[]>('PUT', '/api/orders', { body: { orders } }),
  endTalk: () => request<{ ok: true }>('DELETE', '/api/talk', { keepalive: true }),

  vault: () => request<Bootstrap>('GET', '/api/vault'),
  workspaces: () => request<WorkspaceInfo[]>('GET', '/api/workspaces'),
  addWorkspace: (workspace: { name: string; kind: WorkspaceKind; folder: string }) => request<WorkspaceInfo>('POST', '/api/workspaces', { body: workspace }),
  editWorkspace: (id: string, change: { name?: string; kind?: WorkspaceKind }) => request<{ ok: true }>('PUT', `/api/workspaces/${id}`, { body: change }),
  /** Takes it off the list. Its files stay. */
  removeWorkspace: (id: string) => request<{ ok: true }>('DELETE', `/api/workspaces/${id}`),
  /** Fails with code "running" while a skill works, unless `stop` says to end it. */
  openWorkspace: (id: string, stop = false) => request<{ ok: true }>('POST', `/api/workspaces/${id}/open`, { body: { stop } }),

  /** Tells the server whether someone can see this page. It looks at the disk less often while nobody does. */
  looking: (looking: boolean) => request<{ ok: true }>('PUT', '/api/looking', { body: { looking } }),
  saveSettings: (patch: SettingsPatch) => request<Settings>('PUT', '/api/settings', { body: patch }),

  readNote: (path: NotePath, signal?: AbortSignal) => request<NoteFile>('GET', `/api/notes/${encodePath(path)}`, { signal }),
  /** Fails with code "changed" and `{ content, rev }` when the note changed since `baseRev`. */
  saveNote: (path: NotePath, content: string, baseRev: string | null, keepalive = false) =>
    request<NoteMeta>('PUT', `/api/notes/${encodePath(path)}`, { body: { content, baseRev }, keepalive }),
  /** With `unique`, a taken name gets a number instead of failing. */
  createNote: (path: NotePath, content = '', unique = false) => request<NoteMeta>('POST', '/api/notes', { body: { path, content, unique } }),
  trashNote: (path: NotePath) => request<{ ticket: string }>('DELETE', `/api/notes/${encodePath(path)}`),
  restoreNote: (ticket: string) => request<NoteMeta>('POST', '/api/restore', { body: { ticket } }),
  /** Moves a note or a folder. Links follow. */
  move: (from: string, to: string) => request<{ moved: Record<NotePath, NotePath>; relinked: number }>('POST', '/api/move', { body: { from, to } }),
  createFolder: (path: string) => request<{ ok: true }>('POST', '/api/folders', { body: { path } }),
  /** Works only while the folder is empty. */
  removeFolder: (path: string) => request<{ ok: true }>('DELETE', `/api/folders/${encodePath(path)}`),
  /** `made` says that the note was not there before. */
  daily: (day: string) => request<NoteMeta & { made?: true }>('POST', '/api/daily', { body: { day } }),
  changeTask: (task: { path: NotePath; line: number; text: string }, change: TaskChange) =>
    request<NoteMeta>('POST', '/api/tasks', { body: { path: task.path, line: task.line, text: task.text, ...change } }),
  upload: (file: File) => request<{ path: string }>('POST', `/api/files?name=${encodeURIComponent(file.name)}`, { body: file }),

  /** Adds up to 500 notes. A taken name gets a number. `modified` keeps the age of a note. */
  importNotes: (notes: { path: NotePath; content: string; modified?: number }[]) => request<NoteMeta[]>('POST', '/api/import', { body: { notes } }),
  /** Moves notes and files to the trash, without a ticket for each. */
  trashAll: (paths: string[]) => request<null>('POST', '/api/trash', { body: { paths } }),
  /** Loose ends that were left on purpose. */
  leftEnds: () => request<{ left: string[] }>('GET', '/api/tidy'),
  leaveEnds: (change: { add?: string[]; remove?: string[] }) => request<{ left: string[] }>('POST', '/api/tidy', { body: change }),

  starterNotes: () => request<StarterNote[]>('GET', '/api/setup'),
  /** Only for a vault without notes. Answers with the note to open first. */
  setUp: (choices: SetupRequest) => request<{ open: NotePath | null }>('POST', '/api/setup', { body: choices }),

  /** `limit` is the number of notes to answer with. */
  search: (query: string, signal?: AbortSignal, limit?: number) =>
    request<SearchResult>('GET', `/api/search?q=${encodeURIComponent(query)}${limit ? `&limit=${limit}` : ''}`, { signal }),

  phone: () => request<PhoneStatus>('GET', '/api/phone'),
  setPhoneReminders: (change: { on?: boolean; tasks?: boolean; routine?: boolean; events?: boolean; time?: string }) => request<PhoneStatus>('PUT', '/api/phone/reminders', { body: change }),
  setPhoneAccess: (on: boolean) => request<PhoneStatus>('PUT', '/api/phone/access', { body: { on } }),
  /** The address for one phone, with a code in it that works once. */
  newPhoneCode: () => request<{ url: string; until: number }>('POST', '/api/phone/code'),
  closePhoneCode: () => request<{ ok: true }>('DELETE', '/api/phone/code'),
  removePhone: (id: string) => request<PhoneStatus>('DELETE', `/api/phone/devices/${encodeURIComponent(id)}`),

  claude: () => request<ClaudeStatus>('GET', '/api/claude'),
  skills: () => request<SkillMeta[]>('GET', '/api/skills'),
  skill: (id: string) => request<SkillFile>('GET', `/api/skills/${encodeURIComponent(id)}`),
  sources: () => request<Sources>('GET', '/api/sources'),
  setSource: (id: SourceId, change: { on?: boolean; folder?: string }) => request<Sources>('PUT', `/api/sources/${id}`, { body: change }),
  forgetSource: (id: SourceId) => request<Sources>('POST', `/api/sources/${id}/forget`),
  learn: (id: SourceId, most: number) => request<Run>('POST', `/api/sources/${id}/learn`, { body: { most } }),
  /** Notes with something to fill in. */
  openNotes: () => request<OpenNote[]>('GET', '/api/ask/open'),
  runs: () => request<Run[]>('GET', '/api/runs'),
  startRun: (run: RunRequest & { revises?: string }) => request<Run>('POST', '/api/runs', { body: run }),
  stopRun: (id: string) => request<Run>('POST', `/api/runs/${id}/stop`),
  approveRun: (id: string, draft: { path: NotePath; content: string } | { notes: string[] }) => request<Run>('POST', `/api/runs/${id}/approve`, { body: draft }),
  rejectRun: (id: string) => request<Run>('POST', `/api/runs/${id}/reject`),
  /** Takes a yes or a no back. The draft waits again. */
  undoRun: (id: string) => request<Run>('POST', `/api/runs/${id}/undo`),

  plugins: () => request<PluginInfo[]>('GET', '/api/plugins'),
  /** Where plugins belong, and the examples that are not there yet. */
  pluginSetup: () => request<{ folder: string; examples: PluginExample[] }>('GET', '/api/plugins/setup'),
  /** Switching on needs the `rev` the founder was asked about. */
  switchPlugin: (id: string, change: { on: true; rev: string } | { on: false }) => request<PluginInfo[]>('PUT', `/api/plugins/${encodeURIComponent(id)}`, { body: change }),
  addPluginExample: (id: string) => request<PluginInfo[]>('POST', '/api/plugins', { body: { example: id } }),
  removePlugin: (id: string) => request<{ ticket: string }>('DELETE', `/api/plugins/${encodeURIComponent(id)}`),
  restorePlugin: (ticket: string) => request<PluginInfo[]>('POST', '/api/plugins/restore', { body: { ticket } }),
  pluginCode: (id: string) => request<{ code: string; rev: string }>('GET', `/api/plugins/${id}/code`),
  pluginData: (id: string) => request<Record<string, unknown>>('GET', `/api/plugins/${id}/data`),
  keepPluginData: (id: string, key: string, value: unknown) => request<{ ok: true }>('PUT', `/api/plugins/${id}/data`, { body: { key, value } }),
  savePluginNote: (id: string, path: NotePath, content: string, rev: string) => request<NoteMeta>('POST', `/api/plugins/${id}/save`, { body: { path, content, rev } }),
};
