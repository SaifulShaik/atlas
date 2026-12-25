import { useId, type ComponentProps, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cx } from '../lib/cx.ts';
import css from './fields.module.css';

interface FieldProps {
  label: string;
  /** Hides the label from sight when the place already makes it clear. */
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: string | null;
}

function Field({ id, label, hideLabel, hint, error, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className={css.field}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : css.label}>
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-note`} className={css.error} role="alert">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-note`} className={css.hint}>
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export function TextField({ label, hideLabel, hint, error, className, ...rest }: FieldProps & ComponentProps<'input'>) {
  const id = useId();
  return (
    <Field id={id} {...{ label, hideLabel, hint, error }}>
      <input id={id} className={cx(css.input, className)} aria-invalid={!!error} aria-describedby={hint || error ? `${id}-note` : undefined} {...rest} />
    </Field>
  );
}

export function TextArea({ label, hideLabel, hint, error, className, ...rest }: FieldProps & ComponentProps<'textarea'>) {
  const id = useId();
  return (
    <Field id={id} {...{ label, hideLabel, hint, error }}>
      <textarea id={id} className={cx(css.input, className)} aria-invalid={!!error} aria-describedby={hint || error ? `${id}-note` : undefined} {...rest} />
    </Field>
  );
}

export function Select({ label, hideLabel, hint, error, className, children, ...rest }: FieldProps & ComponentProps<'select'>) {
  const id = useId();
  return (
    <Field id={id} {...{ label, hideLabel, hint, error }}>
      <select id={id} className={cx(css.input, className)} aria-describedby={hint || error ? `${id}-note` : undefined} {...rest}>
        {children}
      </select>
    </Field>
  );
}

/** For settings that take effect at once. */
export function Switch({ label, hint, checked, onChange, disabled }: { label: string; hint?: ReactNode; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <label className={css.switchRow}>
      <span>
        <span className={css.label}>{label}</span>
        {hint && (
          <span id={id} className={css.hint}>
            {hint}
          </span>
        )}
      </span>
      <input type="checkbox" role="switch" aria-label={label} aria-describedby={hint ? id : undefined} className={css.switch} checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

/** A task checkbox or a checkbox in a list. The label is read aloud; show the text next to it. */
export function Check({ label, className, ...rest }: Omit<ComponentProps<'input'>, 'type'> & { label: string }) {
  return <input type="checkbox" aria-label={label} className={cx(css.check, className)} {...rest} />;
}

export interface Segment<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
}

/** Two to four choices where one is always picked. */
export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Segment<T>[]; onChange: (value: T) => void }) {
  const name = useId();
  return (
    <div className={css.segments} role="radiogroup" aria-label={label}>
      {options.map(({ value: option, label: text, icon: Icon }) => (
        <label key={option}>
          <input type="radio" name={name} value={option} checked={option === value} onChange={() => onChange(option)} />
          {Icon && <Icon size={15} strokeWidth={1.75} aria-hidden />}
          {text}
        </label>
      ))}
    </div>
  );
}
