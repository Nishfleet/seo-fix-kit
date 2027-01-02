import { useEffect, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { DEVICE_LABELS, RANK_DEVICES } from "../../../shared/rank-devices.js";
import { ENGINE_LABELS, EXTRA_ENGINES } from "../../../shared/rank-engines.js";
import StatusMessage from "../../StatusMessage.jsx";
import { COUNTRY_OPTIONS, countryName } from "../../lib/countries.js";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { busyControl } from "../../lib/busy-control.js";
import { toast } from "../../lib/toast.js";

export default function RankDevices({ reportId, current }) {
  const path = `/api/reports/${encodeURIComponent(reportId)}/rank-devices`;
  const [state, setState] = useState({ status: "loading", settings: null, error: "" });
  const [placeText, setPlaceText] = useState("");
  const checks = useFieldErrors();
  const [suggestions, setSuggestions] = useState([]);

  useEffect(() => {
    let live = true;
    apiRequest(path).then(({ ok, payload }) => {
      if (!live) return;
      setState(
        ok && payload.ok
          ? { status: "ready", settings: payload.rankDevices, error: "" }
          : { status: "hidden", settings: null, error: "" }
      );
    });
    return () => {
      live = false;
    };
  }, [path]);

  async function save(body) {
    setState((old) => ({ ...old, status: "saving", error: "" }));
    const { ok, payload } = await apiRequest(path, { method: "PUT", body });
    setState((old) =>
      ok && payload.ok
        ? { status: "ready", settings: payload.rankDevices, error: "" }
        : {
            ...old,
            status: "ready",
            error: body.place === undefined ? "" : apiErrorMessage(payload, "That didn’t save. Try again.")
          }
    );
    if (ok && payload.ok) toast("Saved.", { topic: "rank-devices" });
    else if (body.place === undefined)
      toast(apiErrorMessage(payload, "That didn’t save. Try again."), { tone: "error", topic: "rank-devices" });
    setSuggestions(ok && payload.ok ? [] : payload?.suggestions || []);
    if (ok && payload.ok && body.place !== undefined) setPlaceText("");
  }

  function savePlace(event, place = placeText) {
    event?.preventDefault();
    if (state.status !== "saving" && place.trim()) save({ place });
  }

  function choose(devices) {
    if (state.status !== "saving" && devices !== state.settings.devices) save({ devices });
  }

  function toggleEngine(engine) {
    if (state.status === "saving") return;
    const current = state.settings.engines || [];
    save({ engines: current.includes(engine) ? current.filter((item) => item !== engine) : [...current, engine] });
  }

  if (state.status === "loading" || state.status === "hidden") return null;
  const { settings } = state;
  const changed = settings.devices !== (current || "desktop");
  return (
    <div className="rank-devices">
      <label className="rank-market">
        Search country
        <select
          onChange={(event) => {
            setSuggestions([]);
            save({ market: event.target.value === settings.domainMarket ? "" : event.target.value });
          }}
          value={settings.market}
          {...busyControl(state.status === "saving")}
        >
          {COUNTRY_OPTIONS.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
              {code === settings.domainMarket ? " (from the domain)" : ""}
            </option>
          ))}
        </select>
      </label>
      {settings.suggestedMarket && (
        <div className="severity-filter" role="group" aria-label="Suggested search country">
          <BusyButton
            data-tone="all"
            disabled={state.status === "saving"}
            onClick={() => save({ market: settings.suggestedMarket })}
            type="button"
          >
            Use {countryName(settings.suggestedMarket)}, from your page’s language
          </BusyButton>
        </div>
      )}
      <p className="field-note">
        Rank checks, keyword volumes, research and briefs use Google in {countryName(settings.market)}. Changing it
        starts a new history and clears the city or ZIP code.
      </p>
      <div className="severity-filter" role="group" aria-label="Device for rank checks">
        {RANK_DEVICES.map((devices) => (
          <BusyButton
            aria-pressed={settings.devices === devices}
            data-tone="all"
            disabled={devices !== "desktop" && !settings.mobileReady}
            key={devices}
            onClick={() => choose(devices)}
            type="button"
          >
            {DEVICE_LABELS[devices]}
          </BusyButton>
        ))}
      </div>
      <p className="field-note">
        {!settings.mobileReady
          ? "Mobile checks aren’t available yet."
          : settings.devices === "both"
            ? "Each device gets half your keywords, so your plan’s checks stay the same."
            : "Most searches happen on phones, where positions often differ."}
        {changed && " Applies from your next audit."}
      </p>
      <div className="severity-filter" role="group" aria-label="Other search engines to check">
        {EXTRA_ENGINES.map((engine) => (
          <BusyButton
            aria-pressed={(settings.engines || []).includes(engine)}
            data-tone="all"
            disabled={!settings.enginesReady}
            key={engine}
            onClick={() => toggleEngine(engine)}
            type="button"
          >
            Also {ENGINE_LABELS[engine]}
          </BusyButton>
        ))}
      </div>
      <p className="field-note">
        {settings.enginesReady
          ? "Bing feeds Copilot and ChatGPT search. Extra engines check your tracked keywords’ top 10 after each audit, from your data allowance."
          : "Bing and Yahoo checks aren’t available yet."}
      </p>
      <form {...checks.formProps} className="rank-place" onSubmit={checks.guard(savePlace)}>
        <label htmlFor={`rank-place-${reportId}`}>Also check from a city or ZIP code</label>
        {settings.place ? (
          <p className="field-note">
            Checking Google near <strong>{settings.place.name}</strong> after each audit.{" "}
            <BusyButton
              className="text-button"
              disabled={state.status === "saving"}
              onClick={() => save({ place: "" })}
              type="button"
            >
              Stop
            </BusyButton>
          </p>
        ) : (
          <div className="rank-place-row">
            <input
              autoComplete="off"
              {...checks.fieldProps(`rank-place-${reportId}`, "City or ZIP code")}
              onChange={(event) => setPlaceText(event.target.value)}
              placeholder="Leeds or 10001"
              required
              type="text"
              value={placeText}
              {...busyControl(!settings.enginesReady || state.status === "saving")}
            />
            <BusyButton
              className="app-button-secondary"
              disabled={!settings.enginesReady || state.status === "saving"}
              type="submit"
            >
              Add
            </BusyButton>
          </div>
        )}
        {checks.errorFor(`rank-place-${reportId}`)}
        {!settings.place && settings.businessPlace && suggestions.length === 0 && (
          <div className="severity-filter" role="group" aria-label="Place from your Business Profile">
            <BusyButton
              data-tone="all"
              disabled={!settings.enginesReady || state.status === "saving"}
              onClick={() => savePlace(null, settings.businessPlace)}
              type="button"
            >
              Use {settings.businessPlace}, from your Business Profile
            </BusyButton>
          </div>
        )}
        {suggestions.length > 0 && (
          <div className="severity-filter" role="group" aria-label="Places that match">
            {suggestions.map((name) => (
              <button data-tone="all" key={name} onClick={() => savePlace(null, name)} type="button">
                {name}
              </button>
            ))}
          </div>
        )}
        <p className="field-note">
          {settings.enginesReady
            ? "Local searches rank differently. Your tracked keywords’ Google top 10 from that place, from your data allowance. With Business Profile connected, its town is offered here."
            : "City and ZIP checks aren’t available yet."}
        </p>
      </form>
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
    </div>
  );
}
