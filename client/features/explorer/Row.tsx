import { ChevronRight, Ellipsis, Plus } from 'lucide-react';
import { memo, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { cx } from '../../lib/cx.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { Dot, IconButton } from '../../ui/index.ts';
import css from './explorer.module.css';
import type { TreeRow } from './tree.ts';

interface RowProps {
  row: TreeRow;
  index: number;
  top: number;
  /** Has the one tab stop of the tree. */
  active: boolean;
  /** The note that is open. */
  current: boolean;
  /** Would take what is being dragged. */
  target: boolean;
  dragged: boolean;
}

const countLabel = (count: number): string => (count === 0 ? 'empty' : count === 1 ? '1 note' : `${count} notes`);

const place = (row: TreeRow, top: number): CSSProperties => ({ top, '--level': row.level }) as CSSProperties;

const position = (row: TreeRow) => ({ role: 'treeitem', 'aria-level': row.level, 'aria-posinset': row.position, 'aria-setsize': row.siblings });

/** The tree handles clicks and keys for all rows, so rows only draw. `data-act` says which button it was. */
export const Row = memo(function Row({ row, index, top, active, current, target, dragged }: RowProps) {
  const { node, kind } = row;
  const shared = { ...position(row), 'data-row': index, tabIndex: active ? 0 : -1, style: place(row, top) };
  if (kind === 'empty') {
    return (
      <div {...shared} className={cx(css.row, css.empty, target && css.target)}>
        <span className={css.name}>{node.holdsFiles ? 'Pictures and files of your notes' : 'Nothing here yet. '}</span>
        {!node.holdsFiles && <span className={css.add}>Add a note</span>}
      </div>
    );
  }
  const isFolder = node.kind !== 'note';
  const canAdd = node.kind === 'area' || node.kind === 'folder';
  return (
    <div
      {...shared}
      aria-label={canAdd ? `${node.name}, ${countLabel(node.count)}` : node.name}
      aria-expanded={row.open ?? undefined}
      aria-current={current ? 'page' : undefined}
      draggable={!ON_PHONE && !node.fixed && node.kind !== 'area'}
      className={cx(css.row, css[node.kind], current && css.current, target && css.target, dragged && css.dragged)}
    >
      {isFolder && <ChevronRight className={css.chevron} size={13} strokeWidth={2} aria-hidden />}
      {canAdd && row.level === 1 && <Dot hue={node.hue} />}
      <span className={css.name} title={node.name}>
        {node.name}
      </span>
      {canAdd && node.count > 0 && <span className={css.count}>{node.count}</span>}
      {node.kind !== 'more' && (
        <span className={css.actions}>
          {canAdd && <IconButton label={`New note in ${node.name}`} icon={Plus} size="small" data-act="new" tabIndex={active ? 0 : -1} />}
          <IconButton label={`Options for ${node.name}`} icon={Ellipsis} size="small" data-act="menu" aria-haspopup="menu" tabIndex={active ? 0 : -1} />
        </span>
      )}
    </div>
  );
});

interface NameRowProps {
  row: TreeRow;
  index: number;
  top: number;
  label: string;
  value: string;
  check: (name: string) => string | null;
  /** Null when nothing was entered or Escape was pressed. */
  onDone: (name: string | null) => Promise<void> | void;
}

/** A row with a field in it, for a new name. Enter and leaving the field keep the name, Escape does not. */
export function NameRow({ row, index, top, label, value, check, onDone }: NameRowProps) {
  const id = useId();
  const [name, setName] = useState(value);
  const [tried, setTried] = useState(false);
  const done = useRef(false);
  const problem = tried ? check(name) : null;

  const finish = (result: string | null): void => {
    if (done.current) return;
    done.current = true;
    void onDone(result);
  };
  const leave = (): void => finish(name.trim() !== value && !check(name) ? name.trim() : null);
  const onKeyDown = (event: KeyboardEvent): void => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') finish(null);
    if (event.key !== 'Enter') return;
    if (name.trim() === value) finish(null);
    else if (check(name)) setTried(true);
    else finish(name.trim());
  };
  return (
    <div {...position(row)} data-row={index} className={cx(css.row, css.naming)} style={place(row, top)}>
      <input
        className={css.input}
        aria-label={label}
        aria-invalid={!!problem}
        aria-describedby={problem ? id : undefined}
        placeholder={value ? undefined : label}
        value={name}
        autoFocus
        spellCheck={false}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={leave}
      />
      {problem && (
        <p id={id} role="alert" className={css.problem}>
          {problem}
        </p>
      )}
    </div>
  );
}
