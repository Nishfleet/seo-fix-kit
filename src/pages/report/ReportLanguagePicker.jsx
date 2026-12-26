import { useEffect, useState } from "react";
import { REPORT_LANGUAGES } from "../../../shared/report-language.js";
import { fetchReportTranslation, runReportTranslation } from "../../lib/requests.js";
import { currentUiLanguage } from "../../lib/ui-language.js";
import StatusMessage from "../../StatusMessage.jsx";
import { busyControl } from "../../lib/busy-control.js";

const BUSY = { busy: true, message: "Translating the problems and fixes…", tone: "" };

function preferredLanguage() {
  const preferred = currentUiLanguage();
  return Object.hasOwn(REPORT_LANGUAGES, preferred) ? preferred : "en";
}

export function ReportLanguagePicker({ reportId, onChange }) {
  const [language, setLanguage] = useState(preferredLanguage);
  const [state, setState] = useState(() => (language === "en" ? { busy: false, message: "", tone: "" } : BUSY));

  function choose(next) {
    setLanguage(next);
    if (next === "en") {
      setState({ busy: false, message: "", tone: "" });
      onChange("en", null);
      return;
    }
    setState(BUSY);
    load(next);
  }

  async function load(next) {
    try {
      let view = await fetchReportTranslation(reportId, next);
      if (view.locked) {
        setState({ busy: false, message: view.message, tone: "" });
        return;
      }
      if (!view.enabled && !view.dictionary) {
        setState({ busy: false, message: "Translation isn’t switched on yet.", tone: "" });
        return;
      }
      if (!view.dictionary) view = await runReportTranslation(reportId, next);
      onChange(next, view.dictionary);
      setState({
        busy: false,
        message: "Machine-translated. Evidence, URLs and code stay as they are on your site.",
        tone: ""
      });
    } catch (error) {
      setState({ busy: false, message: error.message, tone: "error" });
      onChange("en", null);
    }
  }

  useEffect(() => {
    const preferred = preferredLanguage();
    if (preferred !== "en") load(preferred);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per report, in the language the app is shown in
  }, [reportId]);

  return (
    <div className="report-language">
      <label htmlFor="report-language">Report language</label>
      <select
        {...busyControl(state.busy)}
        id="report-language"
        onChange={(event) => choose(event.target.value)}
        value={language}
      >
        <option value="en">English</option>
        {Object.entries(REPORT_LANGUAGES).map(([code, name]) => (
          <option key={code} lang={code} value={code}>
            {name}
          </option>
        ))}
      </select>
      {state.message && <StatusMessage tone={state.tone || undefined}>{state.message}</StatusMessage>}
    </div>
  );
}
