import { SlidersHorizontal, X } from 'lucide-react';
import { ON_PHONE } from '../../lib/phone.ts';
import { updateSettings } from '../../store/actions.ts';
import { useSettings } from '../../store/vault.ts';
import { DEFECTS_VIEW, useKind } from '../../store/workspaces.ts';
import { Button, IconButton, Menu } from '../../ui/index.ts';
import css from './brain.module.css';

const NAMES = [
  ['none', 'No names'],
  ['few', 'The most important names'],
  ['all', 'All names that fit'],
] as const;

/** How the brain looks. Every choice is saved. */
/** Shows only one kind of note. Not saved: it is a question, not a taste. */
export type Only = 'subscriptions' | 'defects' | null;

export function ViewMenu({ only, onOnly, onReset }: { only: Only; onOnly: (only: Only) => void; onReset: () => void }) {
  const kind = useKind();
  const { labels, spin, showSkills, showDefects } = useSettings().brain;
  return (
    <div className={css.menu}>
      {only && (
        <Button size="small" icon={X} aria-label="Show all notes again" onClick={() => onOnly(null)}>
          Only {(only === 'defects' ? DEFECTS_VIEW[kind] : 'Subscriptions').toLowerCase()}
        </Button>
      )}
      <Menu
        label="Brain options"
        side="top"
        align="end"
        entries={[
          !ON_PHONE && { heading: 'Names' },
          ...(ON_PHONE ? [] : NAMES).map(([value, label]) => ({ label, checked: labels === value, run: () => updateSettings({ brain: { labels: value } }) })),
          !ON_PHONE && '-',
          !ON_PHONE && { label: 'Turn by itself', checked: spin, run: () => updateSettings({ brain: { spin: !spin } }) },
          !ON_PHONE && { label: 'Show what is wrong in red', checked: showDefects, run: () => updateSettings({ brain: { showDefects: !showDefects } }) },
          !ON_PHONE && { label: 'Show skills', checked: showSkills, run: () => updateSettings({ brain: { showSkills: !showSkills } }) },
          !ON_PHONE && '-',
          { heading: 'Show only' },
          { label: 'Subscriptions', checked: only === 'subscriptions', run: () => onOnly(only === 'subscriptions' ? null : 'subscriptions') },
          showDefects && { label: DEFECTS_VIEW[kind], checked: only === 'defects', run: () => onOnly(only === 'defects' ? null : 'defects') },
          '-',
          { label: 'Reset the view', run: onReset },
        ]}
      >
        <IconButton label="Brain options" icon={SlidersHorizontal} tipSide="top" />
      </Menu>
    </div>
  );
}
