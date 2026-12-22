import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { CloseIcon } from "./icons";

/** Accessible modal: closes on Escape and on a click outside the panel; focuses the first control. */
export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
    };
    document.addEventListener("keydown", onKey);
    panel.current?.querySelector<HTMLElement>("input, select, .modal-actions button")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, []);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} ref={panel}>
        <div className="side-head">
          <h2>{title}</h2>
          <button type="button" className="btn btn-sm icon-btn btn-text" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

interface ConfirmOptions {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
}

/**
 * Promise-based confirmation dialog, used instead of window.confirm.
 * Render `dialog` somewhere in the component; `ask()` resolves true/false.
 */
export function useConfirm(): [(options: ConfirmOptions) => Promise<boolean>, ReactNode] {
  const [pending, setPending] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);

  const ask = useCallback(
    (options: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ ...options, resolve })),
    []
  );

  const finish = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };

  const dialog = pending && (
    <Modal title={pending.title} onClose={() => finish(false)}>
      <p>{pending.body}</p>
      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={() => finish(false)}>
          Cancel
        </button>
        <button
          type="button"
          className={pending.danger ? "btn btn-danger btn-danger-outline" : "btn btn-primary"}
          onClick={() => finish(true)}
        >
          {pending.confirmLabel}
        </button>
      </div>
    </Modal>
  );

  return [ask, dialog];
}
