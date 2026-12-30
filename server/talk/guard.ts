import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';

/**
 * Decides what a job on this computer may do. Claude proposes one call at a time, and every one of them passes here
 * before it runs. Reading, writing and moving is fine. What cannot be taken back, or what others would notice, needs a
 * yes of the person first. What could open the computer to somebody else is never possible.
 */
export type Verdict = { ok: true } | { ok: false; why: string; needsYes?: boolean };
const OK: Verdict = { ok: true };
const no = (why: string): Verdict => ({ ok: false, why });
const ask = (what: string): Verdict => ({ ok: false, needsYes: true, why: `${what} needs their yes. Stop here and ask for exactly this in "question".` });

/** Passwords, keys and sign-ins. Nobody has to read them for a job. */
const SECRET = /(?:^|\/)(?:\.(?:ssh|gnupg|aws|azure|kube|docker|netrc|npmrc|pypirc|git-credentials|claude(?:\.json)?|env[^/]*)|\.config\/(?:gh|gcloud|atlas|op)|Library\/(?:Keychains|Cookies|Passwords|Application Support\/(?:Google|Chromium|BraveSoftware|Microsoft Edge|Firefox|Arc|1Password|Bitwarden|Claude)|Containers\/com\.apple\.Safari|Safari)|[^/]*\.(?:pem|p12|pfx|key|keychain(?:-db)?)|id_(?:rsa|ed25519|ecdsa)[^/]*)(?:\/|$)/i;
/** Whatever starts by itself, or runs when somebody opens it. */
const RUNS = /\.(?:command|sh|zsh|bash|tool|app|pkg|mpkg|dmg|scpt|scptd|applescript|workflow|action|shortcut|terminal|jar|py|rb|pl|js|mjs|exe|mobileconfig|plist|webloc|inetloc|fileloc)$/i;

export const SECRET_RULES = ['~/.ssh/**', '~/.gnupg/**', '~/.aws/**', '~/.claude/**', '~/.claude.json', '~/.config/gh/**', '~/.config/atlas/**', '~/.netrc', '~/Library/Keychains/**', '~/Library/Cookies/**', '~/Library/Safari/**', '~/Library/Application Support/Google/**', '**/.env*', '**/*.pem', '**/*.key', '**/id_rsa*', '**/id_ed25519*'].flatMap((path) => ['Read', 'Edit'].map((tool) => `${tool}(${path})`));

const full = (path: string): string => nodePath.resolve(os.homedir(), path.replace(/^~(?=\/|$)/, os.homedir()));
/** Where a path really leads, also when the last part does not exist yet. */
async function real(path: string): Promise<string> {
  const whole = full(path);
  return fs.realpath(whole).catch(async () => (nodePath.dirname(whole) === whole ? whole : nodePath.join(await real(nodePath.dirname(whole)), nodePath.basename(whole))));
}

async function mayRead(path: string): Promise<Verdict> {
  return SECRET.test(full(path)) || SECRET.test(await real(path)) ? no('This place holds passwords or sign-ins. It stays closed.') : OK;
}

/** Changes stay in the folders of the person: not in the system, not in settings that other programs obey. */
async function mayChange(path: string, roots: string[]): Promise<Verdict> {
  const readable = await mayRead(path);
  if (!readable.ok) return readable;
  const place = await real(path);
  const root = (await Promise.all(roots.map(real))).find((one) => place.startsWith(`${one}/`));
  if (!root) return no('Files can only be changed in the home folder.');
  const inside = place.slice(root.length + 1);
  if (/^Library\//.test(inside) && !/^Library\/Mobile Documents\//.test(inside)) return no('Settings of the Mac and its programs stay as they are.');
  if (/(?:^|\/)\./.test(inside)) return no('Hidden files belong to programs. They stay as they are.');
  return OK;
}

/** One plain command, split the way a shell does it. Null when there is more to it than words. */
export function wordsOf(command: string): string[] | null {
  const words: string[] = [];
  let [word, quote, has] = ['', '', false];
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!;
    if (quote === "'") {
      if (c === "'") quote = '';
      else word += c;
    } else if (quote === '"') {
      if (c === '"') quote = '';
      else if (c === '$' || c === '`') return null;
      else if (c === '\\' && /["\\]/.test(command[i + 1] ?? '')) word += command[++i];
      else word += c;
    } else if (c === "'" || c === '"') [quote, has] = [c, true];
    else if (c === ' ' || c === '\t') {
      if (word || has) words.push(word);
      [word, has] = ['', false];
    } else if (c === '\\') {
      if (i + 1 >= command.length || command[i + 1] === '\n') return null;
      word += command[++i];
    } else if (/[;&|<>$`()\n\r{}*?[\]!#]/.test(c)) return null;
    else word += c;
  }
  if (quote) return null;
  if (word || has) words.push(word);
  return words;
}

const LOOKS = new Set(['ls', 'mdfind', 'file', 'wc', 'head', 'tail', 'stat', 'du', 'date', 'mdls', 'cat']);
/** Programs that could run commands, change the system or act on the web. */
const CLOSED = /^(?:terminal|iterm2?|warp|ghostty|script editor|automator|shortcuts(?: events)?|system events|system settings|system preferences|keychain access|passwords|disk utility|installer|google chrome|safari|firefox|arc|microsoft edge|brave browser|claude|atlas|visual studio code|xcode|cursor|remote desktop|image capture)$/i;

/** AppleScript for one program. Text in quotes is only text there, so it is looked at apart from the orders. */
export function judgeScript(script: string, yes: boolean): Verdict {
  const names = [...script.matchAll(/\b(?:application|app)\b\s*("(?:[^"\\]|\\.)*"|\S*)/gi)].map((match) => match[1]!);
  const orders = script.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/--.*$|#.*$/gm, '');
  if (/[«»]|\b(?:do\s+shell|run\s+script|load\s+script|store\s+script|do\s+script|do\s+javascript|execute|administrator|password|use\s+(?:framework|scripting|script)|current\s+application|open\s+location|mount\s+volume|system\s+attribute|keystroke|key\s+code|call\s+method|path\s+to\s+resource|write|run\s+vb\s+macro)\b/i.test(orders)) return no('This order is not possible in a script.');
  for (const name of names) {
    if (!name.startsWith('"')) return no('Name the program in quotes, such as: tell application "Notes".');
    if (CLOSED.test(name.slice(1, -1).replace(/^.*\/|\.app$/gi, ''))) return no(`${name} stays closed for scripts.`);
  }
  if (!yes && /\b(?:send|delete|remove|empty|erase|trash|reply|forward|post|print|purchase|buy|call|accept|decline|move)\b/i.test(orders)) return ask('Sending, deleting or moving something in a program');
  return OK;
}

export interface Rules {
  /** Folders where files may change: home, and the notes. */
  roots: string[];
  /** They said yes to what was asked before. */
  yes: boolean;
}

export async function judge(tool: string, input: Record<string, unknown>, { roots, yes }: Rules): Promise<Verdict> {
  const path = String(input.file_path ?? input.path ?? '~');
  if (tool === 'StructuredOutput') return OK;
  if (tool === 'Read' || tool === 'Glob' || tool === 'Grep') return mayRead(path);
  if (tool === 'Edit' || tool === 'Write') {
    if (tool === 'Write' && RUNS.test(path)) return no('A file that runs by itself cannot be made.');
    return mayChange(path, roots);
  }
  if (tool !== 'Bash' || input.run_in_background || input.dangerouslyDisableSandbox) return no('This is not possible.');
  const words = wordsOf(String(input.command ?? ''));
  if (!words?.length) return no('One plain command at a time, without pipes, variables, wildcards or several lines outside of quotes.');
  const [name, ...rest] = words as [string, ...string[]];
  const flags = rest.filter((one) => one.startsWith('-'));
  const places = rest.filter((one) => !one.startsWith('-'));
  const each = async (check: (path: string) => Promise<Verdict>, paths = places): Promise<Verdict> => (await Promise.all(paths.map(check))).find((one) => !one.ok) ?? OK;
  if (LOOKS.has(name)) return each(mayRead);
  if (name === 'mkdir') return each((one) => mayChange(one, roots));
  if (name === 'cp' || name === 'mv') {
    if (places.length < 2 || !flags.some((flag) => /^-[a-zA-Z]*n/.test(flag)) || flags.some((flag) => /f/.test(flag))) return no(`Use ${name} -n, so that nothing is overwritten.`);
    const target = places.at(-1)!;
    if (RUNS.test(target) && !places.slice(0, -1).every((one) => RUNS.test(one))) return no('A file cannot become one that runs.');
    return name === 'mv' ? each((one) => mayChange(one, roots)) : (await each(mayRead)).ok ? mayChange(target, roots) : each(mayRead);
  }
  if (name === 'trash') return yes ? each((one) => mayChange(one, roots)) : ask('Moving something to the Trash');
  if (name === 'open') {
    if (places.some((one) => /^[a-z][a-z0-9+.-]*:/i.test(one))) return no('Addresses are for a job in the browser.');
    const program = flags.includes('-a') ? rest[rest.indexOf('-a') + 1] : null;
    if (flags.some((flag) => flag !== '-a' && flag !== '-R')) return no('Only open, open -a and open -R.');
    if (program && /^(?:terminal|iterm2?|warp|ghostty|script editor|automator|installer)$/i.test(program.replace(/^.*\/|\.app$/gi, ''))) return no('This program stays closed.');
    const files = places.filter((one) => one !== program);
    return files.some((one) => RUNS.test(one)) && !flags.includes('-R') ? no('A file that runs cannot be opened. Open programs with -a and their name.') : each(mayRead, files);
  }
  if (name === 'osascript') {
    if (rest.length % 2 || rest.some((one, i) => i % 2 === 0 && one !== '-e')) return no('Use osascript -e and the script itself.');
    return judgeScript(rest.filter((_, i) => i % 2).join('\n'), yes);
  }
  return no(`${name} is not possible. There are ls, cat, head, mdfind, mdls, stat, mkdir, cp -n, mv -n, trash, open and osascript -e.`);
}
