import { X509Certificate } from 'node:crypto';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getCertificate } from '../../server/phone/certificate.ts';

let root: string;
let dir: string;
beforeEach(async () => {
  root = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-cert-'));
  dir = nodePath.join(root, 'phone');
});
afterEach(() => fs.rm(root, { recursive: true, force: true }));

const DAY = 24 * 60 * 60_000;
const later = (days: number): Date => new Date(Date.now() + days * DAY);

describe('the certificate for a phone', () => {
  it('is made for one address, by this computer only', async () => {
    const { cert, fingerprint } = await getCertificate(dir, '192.168.1.20');
    const read = new X509Certificate(cert);
    expect(read.checkIP('192.168.1.20')).toBe('192.168.1.20');
    expect(read.checkIP('192.168.1.21')).toBeUndefined();
    expect(read.subject).toBe('CN=Atlas on this computer');
    expect(read.ca).toBe(false);
    expect(read.keyUsage).toEqual(['1.3.6.1.5.5.7.3.1']);
    expect(fingerprint).toMatch(/^(?:[\dA-F]{2}:){31}[\dA-F]{2}$/);
    // Phones refuse certificates that live too long.
    expect(Date.parse(read.validTo) - Date.now()).toBeLessThan(398 * DAY);
  });

  it.skipIf(process.platform === 'win32')('keeps its key for this account alone, also when somebody opened it up', async () => {
    const mode = async (file: string): Promise<number> => (await fs.stat(file)).mode & 0o777;
    await getCertificate(dir, '192.168.1.20');
    expect(await mode(dir)).toBe(0o700);
    expect(await mode(nodePath.join(dir, 'key.pem'))).toBe(0o600);
    await fs.chmod(nodePath.join(dir, 'key.pem'), 0o644);
    await getCertificate(dir, '192.168.1.20');
    expect(await mode(nodePath.join(dir, 'key.pem'))).toBe(0o600);
    expect((await fs.readdir(dir)).sort()).toEqual(['cert.pem', 'key.pem']);
  });

  it('stays the same until it runs out, the address changes or a file is damaged', async () => {
    const first = await getCertificate(dir, '192.168.1.20');
    expect(await getCertificate(dir, '192.168.1.20', { now: later(300) })).toEqual(first);
    const renewed = await getCertificate(dir, '192.168.1.20', { now: later(340) });
    expect(renewed.key).not.toBe(first.key);
    const moved = await getCertificate(dir, '10.0.0.7');
    expect(moved.fingerprint).not.toBe(renewed.fingerprint);
    await fs.writeFile(nodePath.join(dir, 'key.pem'), first.key);
    expect((await getCertificate(dir, '10.0.0.7')).fingerprint).not.toBe(moved.fingerprint);
  });

  it('fails without openssl, and leaves nothing behind', async () => {
    await expect(getCertificate(dir, '192.168.1.20', { openssl: async () => null })).rejects.toThrow('Atlas does not open an unprotected one');
    await expect(fs.readdir(dir)).rejects.toThrow();
  });

  it.each(['0.0.0.0', '8.8.8.8', '192.168.1.20\nx = y'])('makes none for %j', async (address) => {
    await expect(getCertificate(dir, address)).rejects.toThrow('not a private one');
  });
});
