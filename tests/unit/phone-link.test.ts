import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { openLink } from '../../server/phone/link.ts';

const secret = '0123456789abcdef'.repeat(2);

/** A link whose other end is held by the test. */
function pair() {
  const input = new PassThrough();
  const output = new PassThrough();
  const link = openLink({ secret, input, output });
  const asked = async (): Promise<Record<string, unknown>> => {
    const line = String(await new Promise((resolve) => output.once('data', resolve)));
    expect(line.startsWith(`${secret} {`)).toBe(true);
    expect(line.endsWith('\n')).toBe(true);
    return JSON.parse(line.slice(secret.length));
  };
  return { link, input, asked, say: (value: unknown) => input.write(`${JSON.stringify(value)}\n`) };
}

describe('the line to the Mac app', () => {
  it('matches answers to questions, whatever their order', async () => {
    const { link, asked, say } = pair();
    const heard = asked();
    const first = link.ask('one', { title: 'two\nlines', id: 99 });
    expect(await heard).toEqual({ ask: 'one', title: 'two\nlines', id: 1 });
    const second = link.ask('two');
    say({ id: 2, value: 'b' });
    say({ id: 1, value: 'a' });
    expect(await Promise.all([first, second])).toEqual(['a', 'b']);
  });

  it('passes on what went wrong, and gives up when nobody answers', async () => {
    const { link, say } = pair();
    const failed = link.ask('one');
    say({ id: 1, error: 'No room.' });
    await expect(failed).rejects.toThrow('No room.');
    await expect(link.ask('two', {}, 5)).rejects.toThrow('did not answer');
  });

  it('survives nonsense and answers that come in pieces', async () => {
    const { link, input } = pair();
    const answer = link.ask('one');
    input.write('hello\n[]\nnull\n{"id":"1","value":0}\n{"id":7}\n{"id":1,"va');
    input.write('lue":"é"}\n');
    expect(await answer).toBe('é');
  });

  it('hears news', async () => {
    const { link, say } = pair();
    const news = new Promise((resolve) => link.onNews(resolve));
    say({ news: 'network' });
    expect(await news).toBe('network');
  });

  it('ends all questions when the app goes', async () => {
    const { link, input } = pair();
    const answer = link.ask('one');
    input.end();
    await expect(answer).rejects.toThrow('closing');
    await expect(link.ask('two')).rejects.toThrow('closing');
  });

  it('wants a real secret', () => {
    expect(() => openLink({ secret: 'x', input: new PassThrough(), output: new PassThrough() })).toThrow();
  });
});
