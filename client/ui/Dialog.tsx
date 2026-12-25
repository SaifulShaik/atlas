import { CircleAlert, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../lib/cx.ts';
import { dismissToast, useUi, type ConfirmRequest, type TextRequest, type Toast } from '../store/ui.ts';
import { Button, IconButton } from './Button.tsx';
import css from './dialog.module.css';
import { TextField } from './Fields.tsx';

interface DialogProps {
  /** Read aloud when the dialog opens. */
  label: string;
  onClose: () => void;
  wide?: boolean;
  /** Opens near the top instead of the middle. */
  high?: boolean;
  className?: string;
  children: ReactNode;
}

/** A modal window on the browser's own <dialog>: focus stays inside and Escape closes it. */
export function Dialog({ label, onClose, wide, high, className, children }: DialogProps) {
  const element = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const before = document.activeElement;
    const dialog = element.current!;
    dialog.showModal();
    return () => {
      dialog.close();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  return createPortal(
    <dialog
      ref={element}
      aria-label={label}
      className={cx(css.dialog, wide && css.wide, high && css.high, className)}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        // The backdrop belongs to the dialog element itself.
        if (event.target === element.current) onClose();
      }}
    >
      {children}
    </dialog>,
    document.body,
  );
}

function ConfirmDialog({ request, close }: { request: ConfirmRequest; close: () => void }) {
  const answer = (yes: boolean): void => {
    close();
    request.resolve(yes);
  };
  return (
    <Dialog label={request.title} onClose={() => answer(false)}>
      <div className={css.body}>
        <h2>{request.title}</h2>
        {request.body && <p>{request.body}</p>}
        <div className={css.actions}>
          <Button onClick={() => answer(false)}>{request.cancel ?? 'Cancel'}</Button>
          <Button variant={request.danger ? 'danger' : 'primary'} autoFocus onClick={() => answer(true)}>
            {request.confirm}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function TextDialog({ request, close }: { request: TextRequest; close: () => void }) {
  const [value, setValue] = useState(request.value ?? '');
  const [tried, setTried] = useState(false);
  const problem = request.check?.(value) ?? null;
  const answer = (text: string | null): void => {
    close();
    request.resolve(text);
  };
  return (
    <Dialog label={request.title} onClose={() => answer(null)}>
      <form
        className={css.body}
        onSubmit={(event) => {
          event.preventDefault();
          if (problem) setTried(true);
          else answer(value.trim());
        }}
      >
        <h2>{request.title}</h2>
        <TextField label={request.label} value={value} hint={request.hint} error={tried ? problem : null} autoFocus onFocus={(event) => event.target.select()} onChange={(event) => setValue(event.target.value)} />
        <div className={css.actions}>
          <Button onClick={() => answer(null)}>Cancel</Button>
          <Button variant="primary" type="submit">
            {request.confirm}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Shows the question that `confirm()` or `askText()` asked. */
export function DialogHost() {
  const dialog = useUi((state) => state.dialog);
  if (!dialog) return null;
  const close = (): void => useUi.setState({ dialog: null });
  return dialog.kind === 'confirm' ? <ConfirmDialog request={dialog} close={close} /> : <TextDialog request={dialog} close={close} />;
}

function ToastRow({ item }: { item: Toast }) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const time = item.action ? 8000 : item.kind === 'error' ? 7000 : 4000;
    const timer = setTimeout(() => dismissToast(item.id), time);
    return () => clearTimeout(timer);
  }, [held, item]);
  return (
    <div
      className={cx(css.toast, item.kind === 'error' && css.failed)}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {item.kind === 'error' && <CircleAlert size={16} strokeWidth={1.75} aria-hidden />}
      <span>{item.message}</span>
      <span className={css.toastActions}>
        {item.action && (
          <Button
            variant="quiet"
            size="small"
            onClick={() => {
              dismissToast(item.id);
              void item.action!.run();
            }}
          >
            {item.action.label}
          </Button>
        )}
        <IconButton label="Close message" icon={X} size="small" tipSide="top" onClick={() => dismissToast(item.id)} />
      </span>
    </div>
  );
}

export function Toasts() {
  const toasts = useUi((state) => state.toasts);
  const element = useRef<HTMLDivElement>(null);
  // A popover sits above open dialogs, so messages are never hidden behind one.
  useEffect(() => {
    const region = element.current!;
    if (region.matches(':popover-open')) region.hidePopover();
    if (toasts.length) region.showPopover();
  }, [toasts]);
  return (
    <div ref={element} popover="manual" className={css.toasts} role="status" aria-live="polite">
      {toasts.map((item) => (
        <ToastRow key={item.id} item={item} />
      ))}
    </div>
  );
}
