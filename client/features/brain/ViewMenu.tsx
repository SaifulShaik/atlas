import { SlidersHorizontal } from 'lucide-react';
import { updateSettings } from '../../store/actions.ts';
import { useSettings } from '../../store/vault.ts';
import { IconButton, Menu } from '../../ui/index.ts';
import css from './brain.module.css';

const NAMES = [
  ['none', 'No names'],
  ['few', 'The most important names'],
  ['all', 'All names that fit'],
] as const;

/** How the brain looks. Every choice is saved. */
export function ViewMenu({ onReset }: { onReset: () => void }) {
  const { labels, spin, showSkills, showDefects } = useSettings().brain;
  return (
    <div className={css.menu}>
      <Menu
        label="Brain options"
        side="top"
        align="end"
        entries={[
          { heading: 'Names' },
          ...NAMES.map(([value, label]) => ({ label, checked: labels === value, run: () => updateSettings({ brain: { labels: value } }) })),
          '-',
          { label: 'Turn by itself', checked: spin, run: () => updateSettings({ brain: { spin: !spin } }) },
          { label: 'Show what is wrong in red', checked: showDefects, run: () => updateSettings({ brain: { showDefects: !showDefects } }) },
          { label: 'Show skills', checked: showSkills, run: () => updateSettings({ brain: { showSkills: !showSkills } }) },
          '-',
          { label: 'Reset the view', run: onReset },
        ]}
      >
        <IconButton label="Brain options" icon={SlidersHorizontal} tipSide="top" />
      </Menu>
    </div>
  );
}
