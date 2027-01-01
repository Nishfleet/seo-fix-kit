import { useEffect, useId, useRef, useState } from "react";
import { BusyButton } from "./BusyButton.jsx";

/** @param {{ label: import("react").ReactNode, confirmLabel: import("react").ReactNode, confirmDescription?: string, onConfirm: () => void, disabled?: boolean, className?: string, describedBy?: string, ref?: (node: HTMLButtonElement | null) => void }} props
 *   describedBy names the element that explains the button; confirmDescription says what the armed button acts on
 *   (such as whose access it removes) without lengthening its label; ref receives the opening button, so a list can
 *   move focus to another row's action once this row is removed */
export function ConfirmButton({
  label,
  confirmLabel,
  confirmDescription = "",
  onConfirm,
  disabled = false,
  className = "text-button",
  describedBy = undefined,
  ref
}) {
  const [asking, setAsking] = useState(false);
  const confirmRef = useRef(null);
  const labelRef = useRef(null);
  const wasAsking = useRef(false);
  const confirmed = useRef(false);
  const descriptionId = useId();
  useEffect(() => {
    const lost = !document.activeElement || document.activeElement === document.body;
    if (asking) confirmRef.current?.focus();
    else if ((wasAsking.current || (confirmed.current && lost)) && labelRef.current?.isConnected)
      labelRef.current.focus();
    wasAsking.current = asking;
    confirmed.current = false;
  }, [asking]);
  const cancelOnEscape = (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    setAsking(false);
  };
  if (!asking) {
    return (
      <BusyButton
        aria-describedby={describedBy}
        className={className}
        disabled={disabled}
        onClick={() => setAsking(true)}
        ref={(node) => {
          labelRef.current = node;
          ref?.(node);
        }}
        type="button"
      >
        {label}
      </BusyButton>
    );
  }
  /** @param {import("react").FocusEvent<HTMLSpanElement>} event */
  const disarmOnLeave = (event) => {
    if (event.currentTarget.contains(/** @type {Node | null} */ (event.relatedTarget))) return;
    wasAsking.current = false;
    setAsking(false);
  };
  return (
    <span className="confirm-inline" onBlur={disarmOnLeave}>
      {confirmDescription && (
        <span className="sr-only" id={descriptionId}>
          {confirmDescription}
        </span>
      )}
      <BusyButton
        aria-describedby={confirmDescription ? descriptionId : undefined}
        className={`${className} danger-text`.trim()}
        data-menu-close
        disabled={disabled}
        onClick={() => {
          wasAsking.current = false;
          confirmed.current = true;
          setAsking(false);
          onConfirm();
        }}
        onKeyDown={cancelOnEscape}
        ref={confirmRef}
        type="button"
      >
        {confirmLabel}
      </BusyButton>
      <button className={className} onClick={() => setAsking(false)} onKeyDown={cancelOnEscape} type="button">
        Cancel
      </button>
    </span>
  );
}
