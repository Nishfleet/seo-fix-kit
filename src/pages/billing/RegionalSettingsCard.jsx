import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { apiFetch } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { GhostView } from "../../components/GhostView.jsx";
import { TimeZoneSelect } from "../../components/TimeZoneSelect.jsx";
import { UI_LANGUAGES } from "../../../shared/ui-language.js";
import { DATE_LOCALES, browserLocale, browserTimeZone, localeName, sampleDate } from "../../lib/regional.js";
import { SettingsHint } from "./SettingsHint.jsx";
import { currentUiLanguage } from "../../lib/ui-language.js";
import { useNewLook } from "../../lib/new-look.js";
import Sentence from "../../components/Sentence.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useFocusResult } from "../../lib/use-focus-result.js";
import { toast } from "../../lib/toast.js";

const SAVED = "Saved. Scheduled emails now follow this time zone.";

const KEY = ["regional-settings"];

function RegionalForm({ settings, placeholder = false }) {
  const Tag = placeholder ? "div" : "form";
  const fieldId = (name) => (placeholder ? undefined : `regional-${name}`);
  const queryClient = useQueryClient();
  const detectedLocale = browserLocale();
  const newLook = useNewLook();
  const [appLanguage] = useState(currentUiLanguage);
  const [draft, setDraft] = useState(() => ({
    timeZone: settings.timeZone || browserTimeZone(),
    locale: settings.locale || detectedLocale,
    language: settings.clientLanguage || appLanguage
  }));
  const prefilled = !settings.timeZone || (!settings.clientLanguage && appLanguage !== "en");
  const [savedNote, setSavedNote] = useState(false);
  const [openedPrefilled] = useState(prefilled);
  const locales = [...new Set([...DATE_LOCALES, detectedLocale, draft.locale])];
  const dirty =
    prefilled ||
    draft.timeZone !== settings.timeZone ||
    draft.locale !== settings.locale ||
    draft.language !== (settings.clientLanguage || appLanguage);
  const ownCode = settings.language || appLanguage;
  const ownLanguage = ownCode !== draft.language ? UI_LANGUAGES[ownCode] : "";
  const save = useMutation({
    mutationFn: () =>
      apiFetch("/api/account/regional", {
        method: "POST",
        body: { ...draft, appLanguage },
        fallbackError: "Your settings didn’t save. Try again."
      }),
    onSuccess: (payload) => {
      queryClient.setQueryData(KEY, payload);
      if (newLook) toast(SAVED);
      else setSavedNote(true);
    }
  });
  const saveButton = useRef(null);
  const savedStatus = useFocusResult(savedNote && !dirty, saveButton);
  const update = (field) => (value) => {
    setSavedNote(false);
    setDraft((current) => ({ ...current, [field]: value }));
  };

  return (
    <Tag
      className="regional-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending) save.mutate();
      }}
    >
      <div className="regional-grid">
        <div className="regional-field">
          <label htmlFor={fieldId("zone")}>Time zone</label>
          <TimeZoneSelect id={fieldId("zone")} onChange={update("timeZone")} value={draft.timeZone} />
        </div>
        <div className="regional-field">
          <label htmlFor={fieldId("locale")}>{newLook ? "Date format in emails" : "Date format"}</label>
          <select
            id={fieldId("locale")}
            onChange={(event) => update("locale")(event.target.value)}
            value={draft.locale}
          >
            {locales.map((tag) => (
              <option key={tag} lang={tag} value={tag}>
                {localeName(tag)} · {tag}
              </option>
            ))}
          </select>
          {newLook && (
            <Sentence
              aria-live="polite"
              className="app-card-subtle regional-email-sample"
              text="Emails show dates like {0}."
              values={[
                <strong key="d" translate="no">
                  {sampleDate(draft.locale, draft.timeZone)}
                </strong>
              ]}
            />
          )}
        </div>
        <div className="regional-field">
          <label htmlFor={fieldId("language")}>Email and report language</label>
          <select
            id={fieldId("language")}
            onChange={(event) => update("language")(event.target.value)}
            value={draft.language}
          >
            {Object.entries(UI_LANGUAGES).map(([code, name]) => (
              <option key={code} lang={code} value={code}>
                {name}
              </option>
            ))}
          </select>
          {ownLanguage && (
            <span className="app-card-subtle">Your own emails follow the app’s Language menu ({ownLanguage}).</span>
          )}
          <span className="app-card-subtle">Alerts and lead notifications are in English for now.</span>
        </div>
      </div>
      {!newLook && (
        <p className="regional-preview" aria-live="polite">
          <span>Dates look like</span>
          <strong translate="no">{sampleDate(draft.locale, draft.timeZone)}</strong>
        </p>
      )}
      <div className="regional-actions">
        <BusyButton
          busy={save.isPending}
          className="app-button"
          disabled={!newLook && !dirty}
          ref={saveButton}
          type="submit"
        >
          {save.isPending ? "Saving…" : newLook ? "Save language and region" : "Save"}
        </BusyButton>
        {(newLook ? openedPrefilled : prefilled) && (
          <span className="app-card-subtle" style={prefilled ? undefined : { visibility: "hidden" }}>
            Filled in from this browser. Save to use it.
          </span>
        )}
      </div>
      {save.isError && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
      {savedNote && !dirty && (
        <StatusMessage ref={savedStatus} tone="success">
          {SAVED}
        </StatusMessage>
      )}
    </Tag>
  );
}

export default function RegionalSettingsCard() {
  const settings = useQuery({
    queryKey: KEY,
    queryFn: () => apiFetch("/api/account/regional", { fallbackError: "Your settings didn’t load." })
  });
  const newLook = useNewLook();
  return (
    <section className="app-card" aria-labelledby="regional-title">
      <div className="app-card-head">
        <div>
          <div className="settings-title-row">
            <h2 id="regional-title">Language and region</h2>
            <SettingsHint label="Where these are used">
              Client reports, the client portal and client emails use this language unless a client has its own. An
              email whose translation isn’t ready yet goes out in English.
            </SettingsHint>
          </div>
          <p className="app-card-subtle">Scheduled emails go out at 8 AM in this time zone.</p>
        </div>
      </div>
      {settings.isPending ? (
        newLook ? (
          <GhostView label="Loading language and region">
            <RegionalForm placeholder settings={{}} />
          </GhostView>
        ) : (
          <SkeletonRows rows={2} label="Loading language and region" />
        )
      ) : settings.isError ? (
        <LoadError error={settings.error} onRetry={() => settings.refetch()} />
      ) : (
        <RegionalForm settings={settings.data} />
      )}
    </section>
  );
}
