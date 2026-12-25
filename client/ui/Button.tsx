import type { LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';
import css from './button.module.css';
import { Tip } from './Tip.tsx';

export interface ButtonProps extends ComponentProps<'button'> {
  /** One "primary" per view at most. */
  variant?: 'default' | 'primary' | 'quiet' | 'danger';
  size?: 'small' | 'normal' | 'large';
  icon?: LucideIcon;
  /** Shows progress and blocks a second press. */
  busy?: boolean;
  children: ReactNode;
}

export function Button({ variant = 'default', size = 'normal', icon: Icon, busy, className, children, disabled, onClick, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={cx(css.button, css[variant], size === 'small' && css.small, size === 'large' && css.large, className)}
      disabled={disabled}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      onClick={busy ? (event) => event.preventDefault() : onClick}
      {...rest}
    >
      {busy ? <span className={css.busy} aria-hidden /> : Icon && <Icon size={16} strokeWidth={1.75} aria-hidden />}
      {children}
    </button>
  );
}

export interface IconButtonProps extends Omit<ComponentProps<'button'>, 'children'> {
  /** Says what the button does. Shown as a tooltip and read by screen readers. */
  label: string;
  icon: LucideIcon;
  /** Shortcut to show in the tooltip, such as "mod+k". */
  keys?: string;
  size?: 'small' | 'normal';
  tipSide?: 'top' | 'bottom' | 'right';
}

export function IconButton({ label, icon: Icon, keys, size = 'normal', tipSide, className, ...rest }: IconButtonProps) {
  return (
    <Tip text={label} keys={keys} side={tipSide}>
      <button type="button" aria-label={label} className={cx(css.button, css.quiet, css.icon, size === 'small' && css.small, className)} {...rest}>
        <Icon size={size === 'small' ? 15 : 17} strokeWidth={1.75} aria-hidden />
      </button>
    </Tip>
  );
}
