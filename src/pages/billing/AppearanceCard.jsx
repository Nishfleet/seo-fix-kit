import { useSyncExternalStore } from "react";
import { setAppearance, storedAppearance, subscribeAppearance } from "../../lib/appearance.js";

const OPTIONS = [
  ["system", "System"],
  ["light", "Light"],
  ["dark", "Dark"]
];

export default function AppearanceCard() {
  const appearance = useSyncExternalStore(subscribeAppearance, storedAppearance, () => "light");
  return (
    <section className="app-card" aria-labelledby="appearance-title">
      <div className="app-card-head">
        <div>
          <h2 id="appearance-title">Appearance</h2>
          <p className="app-card-subtle">
            Choose light or dark, or follow your device. Saved on this browser. Printed reports always use light.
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
