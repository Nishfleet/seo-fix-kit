import { useEffect } from "react";
import { focusInPlace } from "./focus-in-place.js";

export function useRestoreFocus() {
  useEffect(() => {
    const previous = document.activeElement;
    return () => {
      if (!(previous instanceof HTMLElement) || previous === document.body) return;
      window.requestAnimationFrame(() => {
        const now = document.activeElement;
        if (now && now !== document.body && now.isConnected) return;
        if (previous.isConnected && previous.getClientRects().length) focusInPlace(previous);
      });
    };
  }, []);
}
