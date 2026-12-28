import { lazy, Suspense } from 'react';
import { useRoute } from '../../app/router.ts';
import { A, Page, Skeleton } from '../../ui/index.ts';
import { AboutSettings } from './About.tsx';
import { AreaSettings } from './Areas.tsx';
import { KeySettings } from './Keys.tsx';
import { BrainSettings, NoteSettings } from './Notes.tsx';
import { ReminderSettings } from './Reminders.tsx';
import css from './settings.module.css';
import { SkillSettings } from './Skills.tsx';
import { TalkSettings } from './Talk.tsx';
import { WorkspaceSettings } from './Workspace.tsx';

const PhoneSettings = lazy(() => import('./Phone.tsx'));
const SourceSettings = lazy(() => import('./Sources.tsx'));
const PluginSettings = lazy(() => import('../plugins/PluginSettings.tsx'));

const SECTIONS = [
  { id: 'workspace', name: 'Workspace', View: WorkspaceSettings },
  { id: 'areas', name: 'Areas', View: AreaSettings },
  { id: 'notes', name: 'Notes', View: NoteSettings },
  { id: 'brain', name: 'Brain', View: BrainSettings },
  { id: 'reminders', name: 'Reminders', View: ReminderSettings },
  { id: 'talk', name: 'Talk', View: TalkSettings },
  { id: 'phone', name: 'Phone', View: PhoneSettings },
  { id: 'skills', name: 'Skills', View: SkillSettings },
  { id: 'sources', name: 'Sources', View: SourceSettings },
  { id: 'plugins', name: 'Plugins', View: PluginSettings },
  { id: 'keys', name: 'Keys', View: KeySettings },
  { id: 'about', name: 'About', View: AboutSettings },
];

export default function SettingsView() {
  const wanted = useRoute((state) => (state.route.view === 'settings' ? state.route.section : undefined));
  const { id: open, name, View } = SECTIONS.find((section) => section.id === wanted) ?? SECTIONS[0]!;
  return (
    <Page title="Settings">
      <div className={css.settings}>
        <nav aria-label="Sections of the settings">
          <ul className={css.sections}>
            {SECTIONS.map(({ id, name: label }) => (
              <li key={id}>
                <A to={{ view: 'settings', section: id }} aria-current={id === open ? 'page' : undefined}>
                  {label}
                </A>
              </li>
            ))}
          </ul>
        </nav>
        <section key={open} className={css.section} data-saves aria-labelledby="settings-section">
          <h2 id="settings-section">{name}</h2>
          <Suspense fallback={<Skeleton lines={3} />}>
            <View />
          </Suspense>
        </section>
      </div>
    </Page>
  );
}
