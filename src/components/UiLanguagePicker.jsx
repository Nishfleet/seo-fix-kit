import { useSyncExternalStore } from "react";
import { UI_LANGUAGES } from "../../shared/ui-language.js";
import { currentUiLanguage, setUiLanguage } from "../lib/ui-language.js";

const subscribe = () => () => {};

export function UiLanguagePicker({ className = "" }) {
  const language = useSyncExternalStore(subscribe, currentUiLanguage, () => "en");
  return (
    <label className={`ui-language ${className}`.trim()} translate="no">
      <span className="visually-hidden">Language</span>
      <select aria-label="Language" onChange={(event) => setUiLanguage(event.target.value)} value={language}>
        {Object.entries(UI_LANGUAGES).map(([code, name]) => (
          <option key={code} lang={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
