import { useEffect, useRef } from "react";
import { Icon } from "../../../components/Icon.jsx";
import { useRestoreFocus } from "../../../lib/use-restore-focus.js";
import { holdToasts } from "../../../lib/toast.js";

export function Dialog({ label, className = "", onClose, children, onKeyDown = undefined }) {
  useRestoreFocus();
  const ref = useRef(/** @type {HTMLDialogElement | null} */ (null));
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    if (!dialog.open) dialog.showModal();
    return holdToasts(dialog);
  }, []);
  return (
    <dialog
      aria-label={label}
      className={`agency-dialog ${className}`}
      onKeyDown={onKeyDown}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      ref={ref}
    >
      <div className="agency-dialog-body">
        <button aria-label="Close" className="agency-dialog-close" onClick={onClose} type="button">
          <Icon name="x" size={16} />
        </button>
        {children}
      </div>
    </dialog>
  );
}
