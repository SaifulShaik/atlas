import { Copy } from 'lucide-react';
import type { Theme } from '../../../shared/types.ts';
import { updateSettings } from '../../store/actions.ts';
import { toast } from '../../store/ui.ts';
import { useSettings, useVault } from '../../store/vault.ts';
import { Button, Segments } from '../../ui/index.ts';
import { save } from './save.ts';
import { SavedField } from './SavedField.tsx';
import css from './settings.module.css';
import { WorkspaceList } from './Workspaces.tsx';

const THEMES: { value: Theme; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'Like the computer' },
];

export function WorkspaceSettings() {
  const { name, theme } = useSettings();
  const { path, kind } = useVault((state) => state.info);
  const copy = (): Promise<unknown> =>
    navigator.clipboard.writeText(path).then(
      () => toast('Copied the path.'),
      () => toast('The browser did not allow copying.', { kind: 'error' }),
    );
  return (
    <>
      <SavedField label={kind === 'personal' ? 'Name' : 'Company name'} value={name} maxLength={60} whileTyping check={(text) => (text ? null : kind === 'personal' ? 'Give the workspace a name.' : 'Give the company a name.')} save={(text) => save({ name: text })} />
      <div className={css.item}>
        <h3>Theme</h3>
        <Segments label="Theme" value={theme} options={THEMES} onChange={(value) => void updateSettings({ theme: value })} />
      </div>
      <div className={css.item}>
        <h3>Where your notes are</h3>
        <p className={css.path}>
          <code>{path}</code>
          <Button size="small" icon={Copy} onClick={() => void copy()}>
            Copy the path
          </Button>
        </p>
        <p className={css.hint}>Atlas makes no backups, so include this folder in the backup of your computer. Notes in the trash stay in its hidden folder .atlas.</p>
      </div>
      <WorkspaceList />
    </>
  );
}
