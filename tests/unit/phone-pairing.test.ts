import { describe, expect, it } from 'vitest';
import { PairingCode } from '../../server/phone/pairing.ts';

const clock = () => {
  const time = { now: 1_000_000 };
  return { time, pairing: new PairingCode(() => time.now) };
};
const refusal = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return (error as { code: string }).code;
  }
  return 'none';
};

describe('the code for a phone', () => {
  it('works once', () => {
    const { pairing } = clock();
    const { code } = pairing.make('a');
    expect(Buffer.from(code, 'base64url').length * 8).toBeGreaterThanOrEqual(128);
    expect(pairing.use(code)).toBe('a');
    expect(pairing.waiting).toBeNull();
    expect(refusal(() => pairing.use(code))).toBe('wrong_code');
  });

  it('ends after five minutes', () => {
    const { pairing, time } = clock();
    const { code } = pairing.make('a');
    time.now += 5 * 60_000 - 1;
    expect(pairing.waiting).not.toBeNull();
    time.now += 1;
    expect(pairing.waiting).toBeNull();
    expect(refusal(() => pairing.use(code))).toBe('wrong_code');
  });

  it('is worth nothing after a new one was made', () => {
    const { pairing } = clock();
    const { code } = pairing.make('a');
    const next = pairing.make('b');
    expect(refusal(() => pairing.use(code))).toBe('wrong_code');
    expect(pairing.use(next.code)).toBe('b');
  });

  it('is thrown away after five wrong ones', () => {
    const { pairing } = clock();
    const { code } = pairing.make('a');
    for (const wrong of ['', code.slice(1), `${code} `, null, { code }]) expect(refusal(() => pairing.use(wrong))).toBe('wrong_code');
    expect(pairing.waiting).toBeNull();
    expect(refusal(() => pairing.use(code))).toBe('wrong_code');
  });

  it('is not even looked at when somebody tries too often', () => {
    const { pairing, time } = clock();
    for (let i = 0; i < 20; i++) expect(refusal(() => pairing.use('x'))).toBe('wrong_code');
    const { code } = pairing.make('a');
    expect(refusal(() => pairing.use(code))).toBe('too_many');
    time.now += 60_001;
    expect(pairing.use(code)).toBe('a');
  });
});
