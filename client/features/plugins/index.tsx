import { useEffect } from 'react';
import { A, Empty, Page, Skeleton } from '../../ui/index.ts';
import { Blocks } from './Blocks.tsx';
import { usePlugins, watchPage } from './host.ts';

const toSettings = <A to={{ view: 'settings', section: 'plugins' }}>Open the plugin settings</A>;

/** The page of a plugin. The plugin says what is on it, and Atlas draws it. */
export default function PluginView({ id }: { id: string }) {
  const { plugins, pages, troubles } = usePlugins();
  const page = pages[id];
  const plugin = plugins?.find((one) => one.id === id);
  const there = !!page;
  useEffect(() => (there ? watchPage(id) : undefined), [id, there]);

  if (page) {
    return (
      <Page title={page.title} wide={page.wide} intro={plugin && plugin.name !== page.title ? `From the plugin ${plugin.name}.` : undefined}>
        {page.blocks ? (
          <Blocks plugin={id} name={plugin?.name ?? id} blocks={page.blocks} />
        ) : troubles[id] ? (
          <Empty title="This page cannot be shown" actions={toSettings}>
            {troubles[id]}
          </Empty>
        ) : (
          <Skeleton lines={3} label={`Waiting for ${page.title}`} />
        )}
      </Page>
    );
  }
  if (!plugins) return <Page title="Plugin">{null}</Page>;
  const why = !plugin
    ? 'There is no plugin with this address.'
    : troubles[id]
      ? `It stopped. ${troubles[id]}`
      : plugin.enabled
        ? 'It is on, but it has no page. Its commands are in the list behind Cmd K or Ctrl K.'
        : 'It is switched off. Nothing of it runs.';
  return (
    <Page title={plugin?.name ?? 'Plugin'}>
      <Empty title={plugin ? 'Nothing to show' : 'Not found'} actions={toSettings}>
        {why}
      </Empty>
    </Page>
  );
}
