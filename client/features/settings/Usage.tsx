import { useEffect, useState } from 'react';
import { since, spans, sum, total, type UsageLog } from '../../../shared/talk/usage.ts';
import { api } from '../../lib/api.ts';
import { today } from '../../lib/time.ts';
import css from './settings.module.css';

const show = (tokens: number): string => tokens.toLocaleString('en-US');

/** What talking has used of the Claude plan. */
export function UsageSettings() {
  const [log, setLog] = useState<UsageLog | null>(null);
  useEffect(() => {
    void api.talkUsage().then(setLog, () => {});
  }, []);
  if (!log) return null;
  return (
    <div className={css.item}>
      <h3>Tokens</h3>
      <p>What Claude read and wrote when you talked or typed to Atlas, and for jobs in the browser. Most of it is usually read again from its memory, which counts much less towards your plan. Clear words are understood on this Mac and take none. Ask "How many tokens did I use?" to hear it.</p>
      {Object.keys(log).length ? (
        <table className={css.usage}>
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Talking</th>
              <th scope="col">Browser jobs</th>
              <th scope="col">Read again</th>
              <th scope="col">Total</th>
              <th scope="col">Answers without Claude</th>
            </tr>
          </thead>
          <tbody>
            {spans(today()).map(({ name, from }) => {
              const { talk, jobs, free } = since(log, from);
              const all = sum(talk, jobs);
              return (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>{show(total(talk))}</td>
                  <td>{show(total(jobs))}</td>
                  <td>{show(all.again)}</td>
                  <td>{show(total(all))}</td>
                  <td>{free + all.times ? `${show(free)} of ${show(free + all.times)}` : '0'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p>Nothing yet. Atlas counts from the next answer on.</p>
      )}
    </div>
  );
}
