import { asObject, asText, dataOf, plainOutput, toolName, type Connector, type Item } from './connector.ts';
import type { Call } from './gate.ts';

const SERVER = 'claude.ai Google Drive';
const FOLDER = 'application/vnd.google-apps.folder';
/** What the connector can turn into text. Pictures and films are left out. */
const READABLE = /^(?:text\/|application\/(?:pdf|msword|vnd\.google-apps\.(?:document|presentation|spreadsheet)|vnd\.openxmlformats-officedocument\.(?:wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation)|vnd\.oasis\.opendocument\.(?:text|spreadsheet|presentation))$)/;
const ID = /^[\w-]{10,120}$/;
const PAGE = 50;
/** Twenty lists of fifty. More would not be read in one go anyway. */
const MAX_LISTS = 20;

/**
 * The id in the address of a folder, or null. "My Drive" and shared drives as a whole have ids that begin with "0A".
 * Those are not one folder, so they are refused.
 */
export function folderId(address: unknown): string | null {
  if (typeof address !== 'string') return null;
  let url: URL;
  try {
    url = new URL(address.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'drive.google.com') return null;
  const id = /^\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)\/?$/.exec(url.pathname)?.[1];
  return id && ID.test(id) && !id.startsWith('0A') ? id : null;
}

export const folderAddress = (id: string): string => `https://drive.google.com/drive/folders/${id}`;

interface Found extends Item {
  parent: string;
  type: string;
}

/** One folder of Google Drive and what lies in it, at any depth. */
export function driveConnector(folder: string): Connector {
  // Checked when it was saved. Here once more, because it becomes part of a search.
  if (!ID.test(folder) || folder.startsWith('0A')) throw new Error('No folder of Google Drive');
  const list = toolName(SERVER, 'search_files');
  const read = toolName(SERVER, 'read_file_content');
  const found = new Map<string, Found>();
  let lists = 1;
  const listCall = (pageToken?: string): Call => ({
    tool: list,
    input: { query: `'${folder}' in ancestors and trashed = false`, orderBy: 'modifiedTime desc', pageSize: PAGE, excludeContentSnippets: true, ...(pageToken ? { pageToken } : {}) },
  });

  /** Follows the folders upwards. The search asks for this folder only, and this checks that Google kept to it. */
  const isInside = (item: Found): boolean => {
    let at = item.parent;
    for (let depth = 0; depth < 50; depth++) {
      if (at === folder) return true;
      const above = found.get(at);
      if (above?.type !== FOLDER) return false;
      at = above.parent;
    }
    return false;
  };
  const inside = (): Found[] => [...found.values()].filter((item) => item.type !== FOLDER && isInside(item));

  return {
    id: 'drive',
    name: 'Google Drive',
    server: SERVER,
    list,
    read,
    first: [listCall()],
    take: (_call, output) => {
      const data = dataOf(output);
      for (const file of Array.isArray(data.files) ? data.files.map(asObject) : []) {
        const id = asText(file.id);
        if (!ID.test(id) || file.trashed === true) continue;
        found.set(id, { id, title: asText(file.title), url: `https://drive.google.com/open?id=${id}`, changed: asText(file.modifiedTime) || null, parent: asText(file.parentId), type: asText(file.mimeType) });
      }
      const next = asText(data.nextPageToken);
      return next && Array.isArray(data.files) && data.files.length && lists++ < MAX_LISTS ? [listCall(next)] : [];
    },
    items: () => inside().filter(({ type }) => READABLE.test(type)),
    skipped: () => inside().filter(({ type }) => !READABLE.test(type)).length,
    readCall: ({ id }) => {
      const item = found.get(id);
      if (!item || item.type === FOLDER || !isInside(item)) throw new Error('Not in the chosen folder');
      return { tool: read, input: { fileId: id } };
    },
    textOf: (output) => {
      const texts = Object.values(dataOf(output)).filter((value) => typeof value === 'string');
      return { text: texts.length ? texts.join('\n\n') : plainOutput(output), below: [] };
    },
  };
}
