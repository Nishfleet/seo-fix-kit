import { useSyncExternalStore } from "react";
import { SettingsHint } from "./SettingsHint.jsx";
import { setAppearance, storedAppearance, subscribeAppearance } from "../../lib/appearance.js";
import { useNewLook } from "../../lib/new-look.js";

const OPTIONS = [
  ["system", "System"],
  ["light", "Light"],
  ["dark", "Dark"]
];

export default function AppearanceCard() {
  const appearance = useSyncExternalStore(subscribeAppearance, storedAppearance, () => "light");
  const newLook = useNewLook();
  return (
    <section className="app-card" aria-labelledby="appearance-title">
      <div className="app-card-head">
        <div>
          <div className="settings-title-row">
            <h2 id="appearance-title">Appearance</h2>
            <SettingsHint label="Where this is saved">
              Saved on this browser. Printed reports always use light.
            </SettingsHint>
          </div>
          <p className="app-card-subtle">
            {newLook
              ? "Light, dark, or follow your device. A choice applies at once, with nothing to save."
              : "Light, dark, or follow your device."}
          </p>
        </div>
      </div>
      <div className="segmented appearance-toggle" role="radiogroup" aria-label="Appearance">
        {OPTIONS.map(([value, label]) => (
          <button
            aria-checked={appearance === value}
            className={appearance === value ? "active" : ""}
            key={value}
            onClick={() => setAppearance(value)}
            role="radio"
            type="button"
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}
