import { Icon } from "../../components/Icon.jsx";
import { useNewLook } from "../../lib/new-look.js";
import { ReportMenu } from "../report/ReportMenu.jsx";

export function SettingsHint({ label, children }) {
  const newLook = useNewLook();
  const summary = (
    <summary aria-label={label} title={label}>
      <Icon name="help" size={18} />
    </summary>
  );
  if (!newLook)
    return (
      <details className="settings-hint">
        {summary}
        <p className="settings-hint-text">{children}</p>
      </details>
    );
  return (
    <ReportMenu arrows={false} className="settings-hint" panelClassName="settings-hint-text" summary={summary}>
      {children}
    </ReportMenu>
  );
}
