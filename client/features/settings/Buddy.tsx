import { useEffect, useState } from 'react';
import { buddyApp, type BuddyMode } from '../../lib/macApp.ts';
import { Select } from '../../ui/index.ts';
import css from './settings.module.css';

/** Only in the Mac app. */
export function BuddySettings() {
  const [mode, setMode] = useState<BuddyMode | null>(null);
  useEffect(() => void buddyApp.status().then(({ mode }) => setMode(mode)), []);
  if (!mode) return null;
  return (
    <div className={css.item}>
      <h3>Beside your other apps</h3>
      <p>A little figure waits at the top right of the screen. Say “Hey Atlas” or click it, and the conversation opens next to it, whatever app you are in. Drag it to where it suits you.</p>
      <Select
        label="The little figure"
        hint={mode === 'never' ? '“Hey Atlas” brings the window of Atlas to the front.' : undefined}
        value={mode}
        onChange={({ target }) => void buddyApp.mode(target.value as BuddyMode).then(({ mode }) => setMode(mode))}
      >
        <option value="always">Always there</option>
        <option value="talk">Only while we talk</option>
        <option value="never">Never</option>
      </Select>
    </div>
  );
}
