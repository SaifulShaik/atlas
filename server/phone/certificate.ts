import { execFile } from 'node:child_process';
import { createPrivateKey, generateKeyPairSync, X509Certificate } from 'node:crypto';
import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import { mayListen } from './address.ts';

export interface Certificate {
  key: string;
  cert: string;
  /** SHA-256, as phones show it: "AB:CD:…" */
  fingerprint: string;
}

const DAYS = 365;
/** Made again when fewer days than this are left. */
const RENEW = 30;
const DAY = 24 * 60 * 60_000;

export const NO_OPENSSL = 'Atlas needs the program "openssl" to protect the connection, and it is not on this computer. Install it, then switch this on again. Atlas does not open an unprotected one.';

/** Only from folders with a full path. A program in the folder somebody works in must not be taken for it. */
async function findOpenssl(): Promise<string | null> {
  const name = process.platform === 'win32' ? 'openssl.exe' : 'openssl';
  for (const dir of ['/usr/bin', ...(process.env.PATH ?? '').split(nodePath.delimiter)]) {
    if (!nodePath.isAbsolute(dir)) continue;
    const file = nodePath.join(dir, name);
    if ((await fs.stat(file).catch(() => null))?.isFile()) return file;
  }
  return null;
}

/** Writes a file only this account can read. The rights are there before the words. */
async function putSecret(file: string, text: string): Promise<void> {
  await fs.rm(file, { force: true });
  await fs.writeFile(file, text, { mode: 0o600, flag: 'wx' });
}

/** Reads what is on disk, if it still fits: the same address, the right key, and enough days left. */
async function readKept(dir: string, address: string, now: Date): Promise<Certificate | null> {
  try {
    const [key, cert] = await Promise.all(['key.pem', 'cert.pem'].map((name) => fs.readFile(nodePath.join(dir, name), 'utf8')));
    const read = new X509Certificate(cert!);
    const left = Date.parse(read.validTo) - now.getTime();
    if (left < RENEW * DAY || Date.parse(read.validFrom) > now.getTime() + DAY) return null;
    if (!read.checkIP(address) || !read.checkPrivateKey(createPrivateKey(key!))) return null;
    await fs.chmod(nodePath.join(dir, 'key.pem'), 0o600);
    return { key: key!, cert: cert!, fingerprint: read.fingerprint256 };
  } catch {
    return null;
  }
}

/**
 * The key and certificate for one address of this computer, from `dir` or newly made. Nobody has signed it but this
 * computer, so a phone warns once. The key never leaves the folder. Throws when there is no openssl.
 */
export async function getCertificate(dir: string, address: string, { openssl = findOpenssl, now = new Date() }: { openssl?: () => Promise<string | null>; now?: Date } = {}): Promise<Certificate> {
  // It goes into a file that openssl reads, so nothing but a checked address may come here.
  if (!mayListen(address)) throw new Error('That address is not a private one.');
  const kept = await readKept(dir, address, now);
  if (kept) return kept;
  const program = await openssl();
  if (!program) throw new Error(NO_OPENSSL);

  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await fs.chmod(dir, 0o700);
  const key = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
  await putSecret(nodePath.join(dir, 'key.pem'), key);
  const wish = nodePath.join(dir, 'wish.cnf');
  await putSecret(
    wish,
    ['[req]', 'prompt = no', 'distinguished_name = name', 'x509_extensions = more', '[name]', 'CN = Atlas on this computer', '[more]', 'basicConstraints = critical,CA:FALSE', 'keyUsage = critical,digitalSignature', 'extendedKeyUsage = serverAuth', `subjectAltName = IP:${address}`, ''].join('\n'),
  );
  try {
    const cert = await new Promise<string>((resolve, reject) =>
      execFile(program, ['req', '-new', '-x509', '-sha256', '-days', String(DAYS), '-key', nodePath.join(dir, 'key.pem'), '-config', wish], { timeout: 15_000, windowsHide: true }, (error, output) =>
        error ? reject(new Error('openssl could not make a certificate, so the connection stays closed.')) : resolve(output),
      ),
    );
    await putSecret(nodePath.join(dir, 'cert.pem'), cert);
  } finally {
    await fs.rm(wish, { force: true });
  }
  const made = await readKept(dir, address, new Date());
  if (!made) throw new Error('openssl made a certificate that does not fit, so the connection stays closed.');
  return made;
}
