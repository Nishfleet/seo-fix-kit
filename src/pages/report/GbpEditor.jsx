import { useEffect, useState } from "react";
import { GBP_DAYS, GBP_DESCRIPTION_MAX, GBP_EDIT_FIELDS } from "../../../shared/gbp-edits.js";
import {
  applyGbpEdit,
  fetchGbpEdits,
  previewGbpEdit,
  resolveGoogleUpdate,
  searchGbpCategories,
  undoGbpEdit
} from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";

const STATUS = {
  live: ["Live on Google", "is-live"],
  "in review": ["Google is reviewing it", ""],
  applied: ["Sent to Google", ""],
  "changed on Google": ["Google shows something else", "is-lost"],
  failed: ["Not applied", "is-lost"],
  undone: ["Undone", ""]
};
const DAY_LABELS = {
  MONDAY: "Mon",
  TUESDAY: "Tue",
  WEDNESDAY: "Wed",
  THURSDAY: "Thu",
  FRIDAY: "Fri",
  SATURDAY: "Sat",
  SUNDAY: "Sun"
};

function startValue(field, listing) {
  if (!listing) return "";
  if (field === "description") return listing.description;
  if (field === "websiteUri") return listing.websiteUri;
  if (field === "regularHours") return listing.hours;
  if (field === "primaryCategory") return listing.primaryCategory;
  if (field === "services") return listing.services.join("\n");
  return "";
}

function ValueInput({ field, value, onChange, reportId }) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState([]);
  if (field === "description")
    return (
      <label>
        Description ({String(value).length} of {GBP_DESCRIPTION_MAX})
        <textarea
          maxLength={GBP_DESCRIPTION_MAX}
          rows={5}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
    );
  if (field === "services")
    return (
      <label>
        Services, one per line
        <textarea rows={5} value={value} onChange={(event) => onChange(event.target.value)} />
      </label>
    );
  if (field === "regularHours")
    return (
      <fieldset className="content-score-form">
        <legend>Opening hours</legend>
        {GBP_DAYS.map((day) => {
          const row = value?.[day] || { closed: true, open: "09:00", close: "17:00" };
          const set = (patch) => onChange({ ...value, [day]: { ...row, ...patch } });
          return (
            <div key={day} className="inline-fields">
              <span>{DAY_LABELS[day]}</span>
              <label>
                <input
                  checked={!row.closed}
                  onChange={(event) => set({ closed: !event.target.checked })}
                  type="checkbox"
                />
                Open
              </label>
              <input
                aria-label={`${DAY_LABELS[day]} opens`}
                disabled={row.closed}
                onChange={(event) => set({ open: event.target.value })}
                type="time"
                value={row.open}
              />
              <input
                aria-label={`${DAY_LABELS[day]} closes`}
                disabled={row.closed}
                onChange={(event) => set({ close: event.target.value })}
                type="time"
                value={row.close}
              />
            </div>
          );
        })}
      </fieldset>
    );
  if (field === "primaryCategory")
    return (
      <>
        <label>
          Find a category
          <input
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={async (event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              setOptions(
                (await searchGbpCategories(reportId, query).catch(() => ({ categories: [] }))).categories || []
              );
            }}
            placeholder="Type and press Enter"
            value={query}
          />
        </label>
        {options.length > 0 && (
          <label>
            Primary category
            <select
              onChange={(event) => onChange(options.find((row) => row.name === event.target.value) || value)}
              value={value?.name || ""}
            >
              <option value="">Pick one</option>
              {options.map((row) => (
                <option key={row.name} value={row.name}>
                  {row.displayName}
                </option>
              ))}
            </select>
          </label>
        )}
        {value?.name && (
          <p className="quiet-note">
            Now: {value.displayName || value.name}. The current one stays as an additional category.
          </p>
        )}
      </>
    );
  return (
    <label>
      {field === "photo" ? "Photo address (https://)" : "Website"}
      <input onChange={(event) => onChange(event.target.value)} type="url" value={value} />
    </label>
  );
}

export default function GbpEditor({ reportId }) {
  const [state, setState] = useState({ status: "loading", listings: [], edits: [], error: "", note: "" });
  const [field, setField] = useState("description");
  const [value, setValue] = useState("");
  const [locations, setLocations] = useState([]);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState("");

  async function load(keepNote = "") {
    const payload = await fetchGbpEdits(reportId);
    setState({
      status: payload.connected ? "ready" : "hidden",
      listings: payload.listings || [],
      edits: payload.edits || [],
      error: "",
      note: keepNote
    });
    return payload;
  }

  useEffect(() => {
    let live = true;
    fetchGbpEdits(reportId).then(
      (payload) => {
        if (!live) return;
        setState({
          status: payload.connected ? "ready" : "hidden",
          listings: payload.listings || [],
          edits: payload.edits || [],
          error: "",
          note: ""
        });
        const first = payload.listings?.[0];
        if (first) {
          setLocations([first.name]);
          setValue(startValue("description", first));
        }
      },
      () => live && setState((current) => ({ ...current, status: "hidden" }))
    );
    return () => {
      live = false;
    };
  }, [reportId]);

  const first = state.listings.find((row) => row.name === locations[0]);
  const body = () => ({ edit: { field, value }, locations });

  async function act(key, work) {
    setBusy(key);
    setState((current) => ({ ...current, error: "", note: "" }));
    try {
      await work();
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }));
    }
    setBusy("");
  }

  if (state.status !== "ready" || !state.listings.length) return null;
  const updates = state.listings.flatMap((listing) => listing.googleUpdates.map((row) => ({ ...row, listing })));
  return (
    <>
      <h3>Edit your Business Profile</h3>
      <p className="quiet-note">
        Change your listing here instead of in Google. You see the before and after first, Google reviews each edit, and
        every change can be undone.
      </p>
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {state.note && <StatusMessage tone="success">{state.note}</StatusMessage>}
      {updates.length > 0 && (
        <div className="keyword-rank-grid">
          {updates.map((row) => (
            <KeywordRankRow
              key={`${row.listing.name}-${row.field}`}
              label={`Google changed the ${row.label.toLowerCase()} · ${row.listing.title}`}
              title={`Google's: ${row.google || "empty"}`}
              detail={`Yours: ${row.mine || "empty"}`}
              proof={
                <>
                  <button
                    className="app-button-secondary"
                    disabled={Boolean(busy)}
                    onClick={() =>
                      act(`${row.listing.name}-${row.field}`, async () => {
                        await resolveGoogleUpdate(reportId, {
                          location: row.listing.name,
                          field: row.field,
                          choice: "mine"
                        });
                        await load("Your version was sent back to Google.");
                      })
                    }
                    type="button"
                  >
                    Keep mine
                  </button>{" "}
                  <button
                    className="app-button-secondary"
                    disabled={Boolean(busy)}
                    onClick={() =>
                      act(`${row.listing.name}-${row.field}`, async () => {
                        await resolveGoogleUpdate(reportId, {
                          location: row.listing.name,
                          field: row.field,
                          choice: "google"
                        });
                        await load("Google's version is now yours too.");
                      })
                    }
                    type="button"
                  >
                    Take Google&apos;s
                  </button>
                </>
              }
            />
          ))}
        </div>
      )}
      <form
        className="content-score-form"
        onSubmit={(event) => {
          event.preventDefault();
          act("preview", async () => setPreview((await previewGbpEdit(reportId, body())).rows));
        }}
      >
        <label>
          What to change
          <select
            onChange={(event) => {
              setField(event.target.value);
              setValue(startValue(event.target.value, first));
              setPreview(null);
            }}
            value={field}
          >
            {Object.entries(GBP_EDIT_FIELDS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <ValueInput
          field={field}
          onChange={(next) => {
            setValue(next);
            setPreview(null);
          }}
          reportId={reportId}
          value={value}
        />
        {state.listings.length > 1 && (
          <fieldset>
            <legend>Locations</legend>
            <label>
              <input
                checked={locations.length === state.listings.length}
                onChange={(event) => setLocations(event.target.checked ? state.listings.map((row) => row.name) : [])}
                type="checkbox"
              />
              All {state.listings.length}
            </label>
            {state.listings.map((listing) => (
              <label key={listing.name}>
                <input
                  checked={locations.includes(listing.name)}
                  onChange={(event) =>
                    setLocations((current) =>
                      event.target.checked
                        ? [...current, listing.name]
                        : current.filter((name) => name !== listing.name)
                    )
                  }
                  type="checkbox"
                />
                {listing.title}
              </label>
            ))}
          </fieldset>
        )}
        <button className="app-button-secondary" disabled={busy === "preview" || !locations.length} type="submit">
          {busy === "preview" ? "Checking…" : "Preview the change"}
        </button>
      </form>
      {preview && (
        <>
          <div className="keyword-rank-grid">
            {preview.map((row) => (
              <KeywordRankRow
                key={row.location}
                label={row.changed ? row.title : `${row.title} · already set`}
                title={row.after || "empty"}
                detail={field === "photo" ? "" : `Now: ${row.before || "empty"}`}
                proof=""
                tone={row.changed ? "" : "is-live"}
              />
            ))}
          </div>
          <button
            className="app-button"
            disabled={busy === "apply" || !preview.some((row) => row.changed)}
            onClick={() =>
              act("apply", async () => {
                const payload = await applyGbpEdit(reportId, body());
                const failed = payload.results.filter((row) => row.status === "failed");
                setPreview(null);
                await load(
                  failed.length
                    ? ""
                    : "Sent to Google. Edits usually show within a few hours, after Google reviews them."
                );
                if (failed.length) setState((current) => ({ ...current, error: failed[0].error }));
              })
            }
            type="button"
          >
            {busy === "apply" ? "Sending…" : "Send to Google"}
          </button>
        </>
      )}
      {state.edits.length > 0 && (
        <div className="keyword-rank-grid">
          {state.edits.map((edit) => {
            const [label, tone] = STATUS[edit.status] || [edit.status, ""];
            const canUndo = ["live", "in review", "applied", "changed on Google"].includes(edit.status);
            return (
              <KeywordRankRow
                key={edit.id}
                tone={tone}
                label={`${label} · ${edit.label} · ${edit.locationTitle}`}
                title={edit.after.length > 140 ? `${edit.after.slice(0, 140)}…` : edit.after || "empty"}
                detail={edit.error || (edit.field === "photo" ? "" : `Before: ${edit.before || "empty"}`)}
                proof={
                  canUndo ? (
                    <button
                      className="app-button-secondary"
                      disabled={busy === edit.id}
                      onClick={() =>
                        act(edit.id, async () => {
                          await undoGbpEdit(reportId, edit.id);
                          await load("Undone. Google shows the old value again after its review.");
                        })
                      }
                      type="button"
                    >
                      Undo
                    </button>
                  ) : (
                    ""
                  )
                }
              />
            );
          })}
        </div>
      )}
    </>
  );
}
