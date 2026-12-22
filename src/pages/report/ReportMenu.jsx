import { useEffect, useRef } from "react";
import { Icon } from "../../components/Icon.jsx";

export function ReportMenu({ label = "More actions", children }) {
  const ref = useRef(null);

  useEffect(() => {
    function close(event) {
      const menu = ref.current;
      if (!menu?.open) return;
      if (event.type === "keydown") {
        if (event.key !== "Escape") return;
        menu.open = false;
        menu.querySelector("summary")?.focus();
        return;
      }
      if (!menu.contains(event.target)) menu.open = false;
    }
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  return (
    <details className="report-menu" ref={ref}>
      <summary aria-label={label} className="app-button-secondary report-menu-button">
        <Icon name="more" />
      </summary>
      <div className="report-menu-panel">{children}</div>
    </details>
  );
}
