import { Icon } from "../../components/Icon.jsx";

export function SettingsHint({ label, children }) {
  return (
    <details className="settings-hint">
      <summary aria-label={label} title={label}>
        <Icon name="help" size={18} />
      </summary>
      <p>{children}</p>
    </details>
  );
}
