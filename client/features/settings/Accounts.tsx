import { useState } from 'react';
import type { MailAccount } from '../../../shared/types.ts';
import { updateSettings } from '../../store/actions.ts';
import { useSettings } from '../../store/vault.ts';
import { Button, Select, TextField } from '../../ui/index.ts';
import css from './settings.module.css';

/** The mailboxes that can be named in a conversation. There is no password here, and none is needed. */
export function AccountSettings() {
  const { accounts } = useSettings().talk;
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [at, setAt] = useState<MailAccount['at']>('gmail');
  const [problem, setProblem] = useState<string>();
  const put = (next: MailAccount[]): Promise<boolean> => updateSettings({ talk: { accounts: next } });
  const add = async (): Promise<void> => {
    const plain = name.trim().toLowerCase();
    if (!/^[^\s@/?#]+@[^\s@/?#]+\.[^\s@/?#]+$/.test(address.trim())) return setProblem('Write the whole address, such as ana@example.com.');
    setProblem(undefined);
    if (!(await put([...accounts.filter((one) => one.name !== plain), { name: plain, address: address.trim(), at }]))) return;
    setName('');
    setAddress('');
  };
  return (
    <div className={css.item}>
      <h3>Your email</h3>
      <p>Atlas looks into a mailbox only when you ask, and only into the one you name: "Go through my school email" or "Find my subscriptions in my personal email". It reads in your Chrome, where you are signed in. It can't type there, so it can't write or answer anything, and it is told never to send or delete.</p>
      {accounts.length > 0 && (
        <ul className={css.setups}>
          {accounts.map((account) => (
            <li key={account.name}>
              <span>
                <strong>{account.name}</strong>
                <small>{account.address}</small>
              </span>
              <Button size="small" variant="quiet" aria-label={`Remove ${account.name}`} onClick={() => void put(accounts.filter((one) => one !== account))}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className={css.setup}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <TextField label="I call it" value={name} maxLength={30} placeholder="school" autoComplete="off" onChange={({ target }) => setName(target.value)} />
        <TextField label="Address" type="email" value={address} maxLength={120} placeholder="ana@example.com" autoComplete="off" error={problem} onChange={({ target }) => setAddress(target.value)} />
        <Select label="It is with" value={at} onChange={({ target }) => setAt(target.value as MailAccount['at'])}>
          <option value="gmail">Google</option>
          <option value="outlook">Outlook</option>
        </Select>
        <Button type="submit" disabled={!name.trim() || !address.trim()}>
          Add the mailbox
        </Button>
      </form>
    </div>
  );
}
