import { useMemo, useState } from 'react';
import { money } from '../../../shared/money.ts';
import { readSubscriptionList, type ListRow } from '../../../shared/subscription-list.ts';
import { messageOf } from '../../lib/api.ts';
import { plural } from '../../lib/words.ts';
import { addSubscriptions } from '../../store/subscriptions.ts';
import { tell } from '../../store/tidy.ts';
import { Button, Dialog, Problem, Row, Rows, TextArea } from '../../ui/index.ts';
import css from './subscriptions.module.css';

/** The server takes this many notes at once. */
const MOST = 200;
/** A file that is larger is no list of subscriptions. */
const LARGEST = 200_000;

const detailOf = ({ props }: ListRow): string =>
  [typeof props.price === 'number' ? money(props.price, (props.currency as string | undefined) ?? null) : 'No price', props.every ? `every ${props.every as string}` : 'how often is not known', props.next ? `next on ${props.next as string}` : 'no date'].join(', ');

/** Makes subscriptions out of a list from a spreadsheet. Nothing is saved before somebody has seen what Atlas read. */
export function ImportList({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { rows, skipped } = useMemo(() => readSubscriptionList(text), [text]);

  const readFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    if (file.size > LARGEST) return setProblem('This file is too large for a list of subscriptions.');
    setProblem(null);
    setText(await file.text());
  };
  const save = async (): Promise<void> => {
    if (!rows.length || busy) return;
    setBusy(true);
    try {
      const done = await addSubscriptions(rows.slice(0, MOST));
      onClose();
      void tell(Promise.resolve(done));
    } catch (error) {
      setProblem(messageOf(error));
      setBusy(false);
    }
  };

  return (
    <Dialog label="Paste a list" onClose={onClose} wide>
      <form
        className={css.form}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <h2>Paste a list</h2>
        <TextArea label="One subscription on each line" hint="Copy it from a spreadsheet, with or without the names of the columns." placeholder={'Name, Price, Currency, Every, Next payment\nServer, 90, GBP, month, 2026-05-02'} rows={6} value={text} autoFocus onChange={(event) => setText(event.target.value)} />
        <label className={css.file}>
          Or choose a CSV file
          <input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" onChange={(event) => void readFile(event.target.files?.[0])} />
        </label>
        {rows.length > 0 && (
          <div className={css.preview}>
            <Rows label="What Atlas read">
              {rows.slice(0, MOST).map((row, i) => (
                <Row key={i} title={row.name} detail={detailOf(row)} />
              ))}
            </Rows>
          </div>
        )}
        {skipped.length > 0 && (
          <Problem>
            {plural(skipped.length, 'line')} left out. {skipped[0]!.why}
          </Problem>
        )}
        {rows.length > MOST && <Problem>Only the first {MOST} are added. Add the others after that.</Problem>}
        {problem && <Problem>{problem}</Problem>}
        <div className={css.end}>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" busy={busy} disabled={!rows.length}>
            {rows.length ? `Add ${plural(Math.min(rows.length, MOST), 'subscription')}` : 'Add'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
