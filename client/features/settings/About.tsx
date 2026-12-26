import { useVault } from '../../store/vault.ts';
import css from './settings.module.css';

const SOURCE = 'https://github.com/SaifulShaik/atlas';

export function AboutSettings() {
  const version = useVault((state) => state.info.version);
  return (
    <>
      <p>Atlas is a workspace for a startup, shaped like a brain. Your notes are plain Markdown files, so any other app can read them.</p>
      <dl className={css.about}>
        <dt>Version</dt>
        <dd>{version}</dd>
        <dt>Licence</dt>
        <dd>MIT. You may use, change and share it.</dd>
        <dt>Source</dt>
        <dd>
          <a href={SOURCE} target="_blank" rel="noopener noreferrer">
            github.com/SaifulShaik/atlas
          </a>
        </dd>
      </dl>
    </>
  );
}
