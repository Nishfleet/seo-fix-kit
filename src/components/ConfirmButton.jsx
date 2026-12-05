import { useState } from "react";

export function ConfirmButton({ label, confirmLabel, onConfirm, disabled }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button className="text-button" disabled={disabled} onClick={() => setAsking(true)} type="button">
        {label}
      </button>
    );
  }
  return (
    <span className="confirm-inline">
      <button
        className="text-button danger-text"
        disabled={disabled}
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
        type="button"
      >
        {confirmLabel}
      </button>
      <button className="text-button" onClick={() => setAsking(false)} type="button">
        Cancel
      </button>
    </span>
  );
}
