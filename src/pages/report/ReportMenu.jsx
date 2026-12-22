import { useEffect, useRef } from "react";
import { Icon } from "../../components/Icon.jsx";

export function ReportMenu({
  label = "More actions",
  children,
  summary = null,
  className = "report-menu",
  panelClassName = "report-menu-panel",
  panelProps = {}
}) {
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
    function picked(event) {
      const menu = ref.current;
      const target = event.target instanceof Element ? event.target : null;
      if (menu?.open && target?.closest("[data-menu-close]") && menu.contains(target)) menu.open = false;
    }
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    document.addEventListener("click", picked);
    return () => {
      document.removeEventListener("click", picked);
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  return (
    <details className={className} ref={ref}>
      {summary || (
        <summary aria-label={label} className="app-button-secondary report-menu-button">
          <Icon name="more" />
        </summary>
      )}
      <div className={panelClassName} {...panelProps}>
        {children}
      </div>
    </details>
  );
}
