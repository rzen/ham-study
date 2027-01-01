import { useEffect } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import type { ComponentChildren, RefObject } from 'preact';

export interface DialogButton {
  label: string;
  /** primary, danger or plain */
  style?: 'primary' | 'danger' | '';
  /** focused when the content appears; the first button is if none asks for it */
  focus?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

/** What the dialog shows at one step. */
export interface DialogContent {
  /** focus moves to this step's button when it changes */
  step: string;
  title: string;
  body: ComponentChildren;
  buttons: DialogButton[];
}

interface Props extends DialogContent {
  /** something is under way: the buttons wait, though Escape still cancels */
  busy: boolean;
  dialog: RefObject<HTMLDialogElement | null>;
  /** after the dialog has closed, by a button or by Escape */
  onClose: () => void;
}

/**
 * The one dialog behind the session tools. Its content changes from step to
 * step while it stays open. Close it with `dialog.current.close()`: that hands
 * focus back to where it was, which just removing it does not.
 */
export function SessionDialog({ dialog, step, title, body, buttons, busy, onClose }: Props) {
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (!el.open) el.showModal();
    el.querySelector('.restore-body')!.scrollTop = 0;
    (el.querySelector<HTMLElement>('[data-focus]') ?? el.querySelector<HTMLElement>('.restore-actions button'))?.focus();
  }, [step]);

  // In <body>, out of reach of the rail's styles and click handling.
  return createPortal(
    <dialog ref={dialog} class="restore-dialog" aria-labelledby="restore-title" onClose={onClose}>
      <div class="restore-body">
        <h2 id="restore-title" class="text-lg font-semibold">{title}</h2>
        {body}
      </div>
      <div class="restore-actions">
        {buttons.map((b) => (
          <button
            key={`${step}/${b.label}`}
            type="button"
            class={`btn ${b.style ?? ''}`}
            data-focus={b.focus || undefined}
            disabled={b.disabled}
            // Not `disabled`, which would drop the focus.
            aria-disabled={busy || undefined}
            onClick={() => !busy && b.onClick()}
          >
            {b.label}
          </button>
        ))}
      </div>
    </dialog>,
    document.body,
  );
}
