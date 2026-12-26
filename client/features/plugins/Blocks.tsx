import { useState, type MouseEvent } from 'react';
import { plural } from '../../lib/words.ts';
import { confirm } from '../../store/ui.ts';
import { useVault } from '../../store/vault.ts';
import { Button, Row, Rows, Section, Select, TextField } from '../../ui/index.ts';
import Markdown from '../notes/Markdown.tsx';
import type { Shown, ShownRow } from './blocks.ts';
import css from './blocks.module.css';
import { Columns } from './Columns.tsx';
import { use } from './host.ts';

/** A link can carry text from the notes to a website in its address, so the founder sees the address first. */
async function checkLink(event: MouseEvent, name: string): Promise<void> {
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[href]');
  if (!link || link.origin === location.origin) return;
  event.preventDefault();
  event.stopPropagation();
  const { href } = link;
  const yes = await confirm({ title: 'Leave Atlas and open this address?', body: `${href} The plugin ${name} wrote it, and the website can read all of it.`, confirm: 'Open it' });
  if (yes) window.open(href, '_blank', 'noopener,noreferrer');
}

function TextLine({ plugin, label, value, change }: { plugin: string; label: string; value: string; change: number }) {
  const [text, setText] = useState(value);
  const [from, setFrom] = useState(value);
  if (from !== value) {
    setFrom(value);
    setText(value);
  }
  const done = (): void => {
    if (text !== value) void use(plugin, change, text);
  };
  return <TextField label={label} value={text} onChange={(event) => setText(event.target.value)} onBlur={done} onKeyDown={(event) => event.key === 'Enter' && !event.nativeEvent.isComposing && done()} />;
}

/** Where a row leads: to its note when that exists, else to the plugin. */
export const useTarget = (plugin: string, { note, line, run }: ShownRow): { note?: string; line?: number; onClick?: () => void } => {
  const known = useVault((state) => !!note && state.notes.has(note));
  if (known) return { note: note!, line };
  return run === null ? {} : { onClick: () => void use(plugin, run) };
};

function PluginRow({ plugin, row }: { plugin: string; row: ShownRow }) {
  return <Row title={row.title} detail={row.detail} {...useTarget(plugin, row)} />;
}

export const More = ({ count }: { count: number }) => (count > 0 ? <p className={css.quiet}>{plural(count, 'more is', 'more are')} not shown.</p> : null);

function Part({ plugin, block }: { plugin: string; block: Shown }) {
  switch (block.kind) {
    case 'text':
      return <Markdown source={block.text} offline />;
    case 'rows': {
      const list = block.rows.length ? (
        <Rows label={block.title || undefined}>
          {block.rows.map((row, index) => (
            <PluginRow key={`${row.id}:${index}`} plugin={plugin} row={row} />
          ))}
        </Rows>
      ) : (
        <p className={css.quiet}>{block.empty || 'Nothing here.'}</p>
      );
      const all = (
        <>
          {list}
          <More count={block.more} />
        </>
      );
      return block.title ? (
        <Section title={block.title} count={block.rows.length + block.more}>
          {all}
        </Section>
      ) : (
        <div>{all}</div>
      );
    }
    case 'columns':
      return <Columns plugin={plugin} columns={block.columns} move={block.move} />;
    case 'buttons':
      return (
        <div className={css.buttons}>
          {block.buttons.map(({ label, run, main }, index) => (
            <Button key={index} variant={main ? 'primary' : 'default'} onClick={() => void use(plugin, run)}>
              {label}
            </Button>
          ))}
        </div>
      );
    case 'field':
      return (
        <div className={css.field}>
          {block.choices ? (
            <Select label={block.label} value={block.value} onChange={(event) => void use(plugin, block.change, event.target.value)}>
              {block.choices.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          ) : (
            <TextLine plugin={plugin} label={block.label} value={block.value} change={block.change} />
          )}
        </div>
      );
  }
}

export function Blocks({ plugin, name, blocks }: { plugin: string; name: string; blocks: Shown[] }) {
  const check = (event: MouseEvent): void => void checkLink(event, name);
  return (
    <div className={css.page} onClickCapture={check} onAuxClickCapture={check}>
      {blocks.map((block, index) => (
        <Part key={index} plugin={plugin} block={block} />
      ))}
    </div>
  );
}
