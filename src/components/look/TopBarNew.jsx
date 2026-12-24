import { useCallback, useRef, useState } from "react";
import { Icon } from "../Icon.jsx";
import { openJumpMenu } from "../../lib/shortcuts.js";
import { HelpMenu } from "./HelpMenuNew.jsx";

/** @param {{ onChat: () => void }} props */
export function TopBar({ onChat }) {
  const [helpOpen, setHelpOpen] = useState(false);
  const helpButton = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const closeHelp = useCallback((returnFocus) => {
    setHelpOpen(false);
    if (returnFocus) helpButton.current?.focus();
  }, []);
  const contact = useCallback(() => {
    setHelpOpen(false);
    const button = helpButton.current;
    const chat = document.getElementById("sfk-chat");
    if (button && chat) {
      const box = button.getBoundingClientRect();
      chat.style.setProperty("--nl-help-top", `${Math.round(box.bottom + 6)}px`);
      chat.style.setProperty("--nl-help-right", `${Math.round(window.innerWidth - box.right)}px`);
      chat.dataset.anchored = "";
    }
    const open = chat?.querySelector(".sfk-chat-panel:not([hidden]) textarea");
    if (open instanceof HTMLElement) {
      open.focus();
      return;
    }
    button?.focus();
    onChat();
  }, [onChat]);
  return (
    <div className="nl-topbar">
      <div className="nl-topbar-inner">
        <button className="nl-search" onClick={openJumpMenu} type="button">
          <Icon name="search" size={16} />
          <span>Search sites, reports and pages</span>
          <kbd aria-hidden="true">{/Mac|iPhone|iPad/.test(globalThis.navigator?.platform || "") ? "⌘K" : "Ctrl K"}</kbd>
        </button>
        <span className="nl-topbar-actions nl-help">
          <button
            aria-expanded={helpOpen}
            aria-haspopup="dialog"
            aria-label="Help"
            className="nl-icon-button"
            onClick={() => setHelpOpen((open) => !open)}
            ref={helpButton}
            title="Help"
            type="button"
          >
            <Icon name="help" size={18} />
          </button>
          {helpOpen && <HelpMenu onClose={closeHelp} onContact={contact} trigger={helpButton} />}
        </span>
      </div>
    </div>
  );
}
