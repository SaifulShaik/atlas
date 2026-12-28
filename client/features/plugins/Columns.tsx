import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { cx } from '../../lib/cx.ts';
import { IconButton, NoteLink } from '../../ui/index.ts';
import type { ShownColumn, ShownRow } from './blocks.ts';
import { More, useTarget } from './Blocks.tsx';
import css from './blocks.module.css';
import { use } from './host.ts';

interface CardProps {
  plugin: string;
  row: ShownRow;
  before?: ShownColumn;
  after?: ShownColumn;
  /** Not set when cards stay where they are. */
  moveTo?: (row: ShownRow, column: ShownColumn) => void;
}

function Card({ plugin, row, before, after, moveTo }: CardProps) {
  const { note, line, onClick } = useTarget(plugin, row);
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const target = event.key === 'ArrowLeft' ? before : event.key === 'ArrowRight' ? after : undefined;
    if (!target || !moveTo) return;
    event.preventDefault();
    moveTo(row, target);
  };
  return (
    <li className={css.card} data-card={row.id} draggable={!!moveTo} onKeyDown={onKeyDown} onDragStart={(event) => event.dataTransfer.setData('text/plain', row.title)}>
      <div>
        {note ? (
          <NoteLink path={note} line={line} draggable={false}>
            {row.title}
          </NoteLink>
        ) : onClick ? (
          <button type="button" onClick={onClick}>
            {row.title}
          </button>
        ) : (
          <span>{row.title}</span>
        )}
        {row.detail && <p className={css.quiet}>{row.detail}</p>}
      </div>
      {moveTo && (
        <span className={css.arrows}>
          {before && <IconButton size="small" icon={ArrowLeft} label={`Move to ${before.title}`} onClick={() => moveTo(row, before)} />}
          {after && <IconButton size="small" icon={ArrowRight} label={`Move to ${after.title}`} onClick={() => moveTo(row, after)} />}
        </span>
      )}
    </li>
  );
}

/** Lists next to each other. Cards move by dragging, with the small arrows, or with the arrow keys. */
export function Columns({ plugin, columns, move }: { plugin: string; columns: ShownColumn[]; move: number | null }) {
  const box = useRef<HTMLDivElement>(null);
  const dragged = useRef<ShownRow | null>(null);
  const follow = useRef<{ card: string; to: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [said, setSaid] = useState('');

  // The card that was moved keeps the focus in its new column. The lists can be drawn again for another reason
  // before it gets there, so this waits for it, unless the person has gone on to something else.
  useLayoutEffect(() => {
    if (!follow.current) return;
    const { card: id, to } = follow.current;
    const card = [...box.current!.querySelectorAll<HTMLElement>('[data-card]')].find((one) => one.dataset.card === id);
    const at = document.activeElement;
    const elsewhere = at !== null && at !== document.body && !card?.contains(at);
    if (!elsewhere && !columns.find((column) => column.id === to)?.rows.some((row) => row.id === id)) return;
    follow.current = null;
    if (!elsewhere) card?.querySelector<HTMLElement>('a, button')?.focus();
  }, [columns]);

  const moveTo = (row: ShownRow, column: ShownColumn): void => {
    if (move === null || column.rows.includes(row)) return;
    follow.current = { card: row.id, to: column.id };
    setSaid(`${row.title}: ${column.title}`);
    void use(plugin, move, row.id, column.id);
  };

  return (
    <div ref={box} className={css.columns}>
      <span className="sr-only" role="status">
        {said}
      </span>
      {columns.map((column, at) => (
        <section
          key={column.id}
          aria-label={column.title}
          className={cx(css.column, over === column.id && css.over)}
          onDragStart={(event) => {
            const id = (event.target as HTMLElement).closest<HTMLElement>('[data-card]')?.dataset.card;
            dragged.current = column.rows.find((row) => row.id === id) ?? null;
          }}
          onDragEnd={() => {
            dragged.current = null;
            setOver(null);
          }}
          onDragOver={(event) => {
            if (move === null || !dragged.current) return;
            event.preventDefault();
            if (over !== column.id) setOver(column.id);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
          }}
          onDrop={(event) => {
            event.preventDefault();
            if (dragged.current) moveTo(dragged.current, column);
            setOver(null);
          }}
        >
          <h2>
            {column.title} <span className={css.quiet}>{column.rows.length + column.more}</span>
          </h2>
          {column.rows.length ? (
            <ul>
              {column.rows.map((row, index) => (
                <Card key={`${row.id}:${index}`} plugin={plugin} row={row} before={columns[at - 1]} after={columns[at + 1]} moveTo={move === null ? undefined : moveTo} />
              ))}
            </ul>
          ) : (
            <p className={css.quiet}>{column.empty || 'Nothing here.'}</p>
          )}
          <More count={column.more} />
        </section>
      ))}
    </div>
  );
}
