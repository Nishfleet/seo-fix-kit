import { useEffect, useRef, useState } from "react";

export function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  disabled = false,
  className = "text-button",
  describedBy = undefined
}) {
  const [asking, setAsking] = useState(false);
  const confirmRef = useRef(null);
  const labelRef = useRef(null);
  const wasAsking = useRef(false);
  useEffect(() => {
    if (asking) confirmRef.current?.focus();
    else if (wasAsking.current && labelRef.current?.isConnected) labelRef.current.focus();
    wasAsking.current = asking;
  }, [asking]);
  const cancelOnEscape = (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    setAsking(false);
  };
  if (!asking) {
    return (
      <button
        aria-describedby={describedBy}
        className={className}
        disabled={disabled}
        onClick={() => setAsking(true)}
        ref={labelRef}
        type="button"
      >
        {label}
      </button>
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
      <button
        className={`${className} danger-text`.trim()}
        disabled={disabled}
        onClick={() => {
          wasAsking.current = false;
          setAsking(false);
          onConfirm();
        }}
        onKeyDown={cancelOnEscape}
        ref={confirmRef}
        type="button"
      >
        {confirmLabel}
      </button>
      <button className={className} onClick={() => setAsking(false)} onKeyDown={cancelOnEscape} type="button">
        Cancel
      </button>
    </span>
  );
}
