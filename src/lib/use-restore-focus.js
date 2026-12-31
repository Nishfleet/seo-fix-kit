import { useEffect } from "react";
import { focusInPlace } from "./focus-in-place.js";

export function useRestoreFocus() {
  useEffect(() => {
    const previous = document.activeElement;
    return () => {
      window.requestAnimationFrame(() => {
        const now = document.activeElement;
        if (now && now !== document.body && now.isConnected) return;
        const opener = previous instanceof HTMLElement && previous !== document.body;
        if (opener && previous.isConnected && previous.getClientRects().length) return focusInPlace(previous);
        const heading = document.querySelector("main h1");
        if (!(heading instanceof HTMLElement)) return;
        if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
        focusInPlace(heading, { reveal: false });
      });
    };
  }, []);
}
