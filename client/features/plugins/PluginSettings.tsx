import { Copy, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { RIGHTS } from '../../../shared/plugins.ts';
import type { PluginExample, PluginInfo } from '../../../shared/types.ts';
import { api, messageOf } from '../../lib/api.ts';
import { useNextFocus } from '../../lib/useNextFocus.ts';
import { toast } from '../../store/ui.ts';
import { A, Button, Dialog, IconButton, Problem, Row, Rows, Skeleton, Switch } from '../../ui/index.ts';
import settings from '../settings/settings.module.css';
import { addExample, loadPlugins, removePlugin, switchOff, switchOn, usePlugins } from './host.ts';
import css from './plugins.module.css';

const GUIDE = 'https://github.com/SaifulShaik/atlas/blob/main/docs/plugins.md';

const mayDo = ({ may }: PluginInfo): string => (may.includes('write') ? 'Reads and changes your notes' : may.includes('read') ? 'Reads your notes' : 'Does not see your notes');

/** Asks before a plugin runs for the first time, and again after its files changed. */
function Consent({ plugin, close }: { plugin: PluginInfo; close: () => void }) {
  const [busy, setBusy] = useState(false);
  const title = `Switch on ${plugin.name}?`;
  const yes = async (): Promise<void> => {
    setBusy(true);
    await switchOn(plugin).catch(async (error: unknown) => {
      toast(messageOf(error), { kind: 'error' });
      await loadPlugins();
    });
    close();
  };
  return (
    <Dialog label={title} onClose={close}>
      <div className={css.consent}>
        <h2>{title}</h2>
        <p>
          {plugin.changed && 'Its files changed since you switched it on. '}
          {plugin.author ? `Its files name ${plugin.author} as the author, which nobody has checked.` : 'It does not say who made it.'} Switch it on only if you trust where you got it.
        </p>
        <div>
          <h3>It can</h3>
          <ul>
            {plugin.may.map((right) => (
              <li key={right}>{RIGHTS[right]}</li>
            ))}
            <li>Add commands and a page of its own</li>
          </ul>
        </div>
        <div>
          <h3>It cannot</h3>
          <ul>
            <li>Use the internet, or open other files on this computer</li>
            <li>See or change the rest of Atlas</li>
          </ul>
        </div>
        {plugin.may.includes('write') && <p>A web address it writes into a note can carry your text away when you open it. Atlas keeps a copy of each note before the first change of the day.</p>}
        <div className={css.actions}>
          <Button autoFocus onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void yes()}>
            Switch on
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function Plugin({ plugin, ask }: { plugin: PluginInfo; ask: () => void }) {
  const { id, name, version, author, enabled, changed, problem } = plugin;
  const page = usePlugins((state) => state.pages[id]);
  const trouble = usePlugins((state) => state.troubles[id]);
  const wrong = problem ?? trouble ?? (changed ? 'Its files changed, so it is off. Look at it again before you switch it on.' : null);
  return (
    <li className={css.plugin}>
      <Switch label={name} hint={plugin.description || undefined} checked={enabled} disabled={!!problem} onChange={(on) => (on ? ask() : void switchOff(id))} />
      <div className={css.foot}>
        <p>{[version, author && `by ${author}`, !problem && mayDo(plugin)].filter(Boolean).join(' · ')}</p>
        {page && <A to={{ view: 'plugin', id }}>Open {page.title}</A>}
        <IconButton size="small" icon={Trash2} label={`Move ${name} to the trash`} onClick={() => void removePlugin(plugin)} />
      </div>
      {wrong && <p className={css.wrong}>{wrong}</p>}
    </li>
  );
}

/** The plugins page inside Settings: what is installed, what is on, and how to add one. */
export default function PluginSettings() {
  const { plugins, error } = usePlugins();
  const [asked, setAsked] = useState<PluginInfo | null>(null);
  const [setup, setSetup] = useState<{ folder: string; examples: PluginExample[] } | null>(null);
  const list = useNextFocus('li', 'input:enabled, button');

  // Examples that are in the list already are not offered again.
  const ids = plugins?.map((plugin) => plugin.id).join();
  useEffect(() => {
    let current = true;
    api.pluginSetup().then(
      (found) => current && setSetup(found),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [ids]);

  if (error && !plugins) {
    return (
      <Problem action={<Button onClick={() => void loadPlugins()}>Try again</Button>}>The plugins could not be loaded. {error}</Problem>
    );
  }
  if (!plugins) return <Skeleton lines={3} label="Loading the plugins" />;

  const add = (id: string): Promise<void> => addExample(id).catch((reason: unknown) => void toast(messageOf(reason), { kind: 'error' }));
  const copy = (path: string): Promise<unknown> =>
    navigator.clipboard.writeText(path).then(
      () => toast('Copied the path.'),
      () => toast('The browser did not allow copying.', { kind: 'error' }),
    );
  return (
    <>
      <p className={settings.hint}>Plugins add commands and pages to Atlas. A new one stays off until you switch it on here.</p>
      <div {...list}>
        {plugins.length ? (
          <ul className={css.plugins}>
            {plugins.map((plugin) => (
              <Plugin key={plugin.id} plugin={plugin} ask={() => setAsked(plugin)} />
            ))}
          </ul>
        ) : (
          <p className={css.none}>
            No plugins yet.
            <br />
            Add an example, or write one of your own.
          </p>
        )}
      </div>
      {!!setup?.examples.length && (
        <div className={css.examples}>
          <h3>Examples</h3>
          <Rows>
            {setup.examples.map(({ id, name, description }) => (
              <Row
                key={id}
                title={name}
                detail={description}
                side={
                  <Button size="small" icon={Plus} aria-label={`Add ${name}`} onClick={() => void add(id)}>
                    Add
                  </Button>
                }
              />
            ))}
          </Rows>
        </div>
      )}
      {setup && (
        <div className={settings.item}>
          <h3>Write your own</h3>
          <p className={settings.hint}>
            A plugin is a folder with two small files.{' '}
            <a href={GUIDE} target="_blank" rel="noopener noreferrer">
              The guide
            </a>{' '}
            takes you to your first one in about ten minutes. Put it here:
          </p>
          <p className={settings.path}>
            <code>{setup.folder}</code>
            <Button size="small" icon={Copy} onClick={() => void copy(setup.folder)}>
              Copy the path
            </Button>
          </p>
        </div>
      )}
      {asked && <Consent plugin={asked} close={() => setAsked(null)} />}
    </>
  );
}
