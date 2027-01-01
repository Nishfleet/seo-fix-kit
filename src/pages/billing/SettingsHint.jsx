import { useEffect, useRef } from "react";
import { Icon } from "../../components/Icon.jsx";
import { placeMenu } from "../../lib/place-menu.js";

export function SettingsHint({ label, children }) {
  const text = useRef(/** @type {HTMLParagraphElement | null} */ (null));
  const release = useRef(() => {});
  useEffect(() => () => release.current(), []);
  return (
    <details
      className="settings-hint"
      onToggle={(event) => {
        release.current();
        const { open } = event.currentTarget;
        release.current = open ? placeMenu(text.current, event.currentTarget.querySelector("summary")) : () => {};
      }}
    >
      <summary aria-label={label} title={label}>
        <Icon name="help" size={18} />
      </summary>
      <p ref={text}>{children}</p>
    </details>
  );
}
