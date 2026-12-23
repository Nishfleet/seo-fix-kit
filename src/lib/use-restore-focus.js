import { useEffect } from "react";

export function useRestoreFocus() {
  useEffect(() => {
    const previous = document.activeElement;
    return () => {
      if (!(previous instanceof HTMLElement) || previous === document.body) return;
      window.requestAnimationFrame(() => {
        const now = document.activeElement;
        if (now && now !== document.body && now.isConnected) return;
        if (previous.isConnected && previous.getClientRects().length) previous.focus();
      });
    };
  }, []);
}
