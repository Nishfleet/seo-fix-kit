import { useEffect, useState } from "react";
import { GBP_DAYS, GBP_DESCRIPTION_MAX, GBP_EDIT_FIELDS } from "../../../shared/gbp-edits.js";
import { PLACE_ACTION_TYPES } from "../../../shared/profile-actions.js";
import {
  applyGbpEdit,
  fetchGbpAttributes,
  fetchGbpEdits,
  fetchGbpLinks,
  previewGbpEdit,
  resolveGoogleUpdate,
  searchGbpCategories,
  undoGbpEdit
} from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { HelpLink } from "../../components/HelpLink.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";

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
  if (field === "additionalCategories") return listing.additionalCategories || [];
  if (field === "services") return listing.services.join("\n");
  if (field === "specialHours") {
    const today = new Date().toISOString().slice(0, 10);
    const rows = (listing.specialHours || []).filter((row) => row.date >= today);
    return rows.length ? rows : [{ ...BLANK_DAY }];
  }
  if (field === "attributes" || field === "links") return {};
  if (field === "bookingLink") return { type: "APPOINTMENT", uri: "" };
  return "";
}

const BLANK_DAY = { date: "", closed: true, open: "09:00", close: "17:00" };

const shortDate = (date) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });

function SpecialHoursInput({ holidays = [], value, onChange }) {
  const rows = Array.isArray(value) ? value : [];
  const taken = new Set(rows.map((row) => row.date));
  const suggested = holidays.filter((holiday) => !taken.has(holiday.date));
  const addHoliday = (holiday) => onChange([...rows.filter((row) => row.date), { ...BLANK_DAY, date: holiday.date }]);
  const set = (index, patch) => onChange(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  return (
    <fieldset className="content-score-form">
      <legend>Holiday hours</legend>
      {rows.map((row, index) => (
        <div ref={handOnFocus} key={index} className="inline-fields">
          <input
            aria-label="Date"
            onChange={(event) => set(index, { date: event.target.value })}
            type="date"
            value={row.date}
          />
          <label>
            <input
              checked={!row.closed}
              onChange={(event) => set(index, { closed: !event.target.checked })}
              type="checkbox"
            />
            Open
          </label>
          <input
            aria-label="Opens"
            disabled={row.closed}
            onChange={(event) => set(index, { open: event.target.value })}
            type="time"
            value={row.open}
          />
          <input
            aria-label="Closes"
            disabled={row.closed}
            onChange={(event) => set(index, { close: event.target.value })}
            type="time"
            value={row.close}
          />
          <button
            className="app-button-secondary"
            onClick={() => onChange(rows.filter((_, at) => at !== index))}
            type="button"
          >
            Remove
          </button>
        </div>
      ))}
      <button className="app-button-secondary" onClick={() => onChange([...rows, { ...BLANK_DAY }])} type="button">
        Add a date
      </button>
      {suggested.length ? (
        <div className="inline-fields">
          <span className="quiet-note">Coming up:</span>
          {suggested.map((holiday) => (
            <button
              className="app-button-secondary"
              key={holiday.date}
              onClick={() => addHoliday(holiday)}
              type="button"
            >
              {holiday.name} · {shortDate(holiday.date)}
            </button>
          ))}
        </div>
      ) : null}
      <p className="quiet-note">Dates you leave out keep the holiday hours they already have.</p>
    </fieldset>
  );
}

function AttributesInput({ reportId, location, value, onChange }) {
  const [options, setOptions] = useState(null);
  useEffect(() => {
    let live = true;
    fetchGbpAttributes(reportId, location).then(
      (payload) => live && setOptions(payload.attributes || []),
      () => live && setOptions([])
    );
    return () => {
      live = false;
    };
  }, [reportId, location]);
  if (!options) return <p className="quiet-note">Loading the attributes Google offers for your category…</p>;
  if (!options.length) return <p className="quiet-note">Google offers no yes-or-no attributes for this category.</p>;
  const shown = (row) => (Object.hasOwn(value || {}, row.name) ? value[row.name] : row.value);
  return (
    <fieldset className="content-score-form">
      <legend>Attributes</legend>
      {options.map((row) => (
        <label key={row.name}>
          {row.group ? `${row.group}: ${row.label}` : row.label}
          <select
            onChange={(event) => {
              const next = { ...(value || {}) };
              const choice = event.target.value === "" ? null : event.target.value === "yes";
              if (choice === row.value) delete next[row.name];
              else next[row.name] = choice;
              onChange(next);
            }}
            value={shown(row) === null ? "" : shown(row) ? "yes" : "no"}
          >
            <option value="">Not set</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </select>
        </label>
      ))}
    </fieldset>
  );
}

function useProfileLinks(reportId, location) {
  const [state, setState] = useState(null);
  useEffect(() => {
    let live = true;
    fetchGbpLinks(reportId, location).then(
      (payload) => live && setState({ links: payload.links || {}, placeActions: payload.placeActions }),
      () => live && setState({ links: {}, placeActions: null })
    );
    return () => {
      live = false;
    };
  }, [reportId, location]);
  return state;
}

const LINK_FIELDS = [
  ["whatsapp", "WhatsApp number", "tel", "+44 7700 900123"],
  ["sms", "Number that takes texts", "tel", "+1 555 010 0199"],
  ["menu", "Menu page", "url", "https://example.com/menu"]
];

const plainNumber = (key, uri) =>
  key === "whatsapp" ? uri.replace(/^https:\/\/wa\.me\//i, "+") : key === "sms" ? uri.replace(/^sms:/i, "") : uri;

function LinksInput({ reportId, location, value, onChange }) {
  const current = useProfileLinks(reportId, location);
  if (!current) return <p className="quiet-note">Loading your current links…</p>;
  const shown = (key) => (Object.hasOwn(value || {}, key) ? value[key] : plainNumber(key, current.links[key] || ""));
  return (
    <fieldset className="content-score-form">
      <legend>Message and menu links</legend>
      {LINK_FIELDS.map(([key, label, type, placeholder]) => (
        <label key={key}>
          {label}
          <input
            onChange={(event) => onChange({ ...(value || {}), [key]: event.target.value })}
            placeholder={placeholder}
            type={type}
            value={shown(key)}
          />
        </label>
      ))}
      <p className="quiet-note">
        A WhatsApp or text number adds a Message button next to Call on Google Maps. Use a number someone answers, and
        clear a box to remove that link.
      </p>
    </fieldset>
  );
}

function BookingLinkInput({ reportId, location, value, onChange }) {
  const current = useProfileLinks(reportId, location);
  const rows = current?.placeActions || [];
  return (
    <fieldset className="content-score-form">
      <legend>Book or order link</legend>
      <label>
        Button
        <select onChange={(event) => onChange({ ...value, type: event.target.value })} value={value?.type || ""}>
          {Object.entries(PLACE_ACTION_TYPES).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Your page
        <input
          onChange={(event) => onChange({ ...value, uri: event.target.value })}
          placeholder="https://example.com/book"
          type="url"
          value={value?.uri || ""}
        />
      </label>
      {rows.length > 0 && (
        <ul className="quiet-note">
          {rows.map((row) => (
            <li key={row.name}>
              {PLACE_ACTION_TYPES[row.type]}: {row.uri}
              {row.preferred ? " · preferred" : ""}
              {row.fromGoogle ? " · added by Google" : ""}
            </li>
          ))}
        </ul>
      )}
      <p className="quiet-note">
        Your link is saved as the preferred one, so Maps opens it before any link Google added.
      </p>
    </fieldset>
  );
}

function CategorySearch({ reportId, label, onPick }) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState([]);
  return (
    <>
      <label>
        {label}
        <input
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={async (event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            setOptions((await searchGbpCategories(reportId, query).catch(() => ({ categories: [] }))).categories || []);
          }}
          placeholder="Type and press Enter"
          value={query}
        />
      </label>
      {options.length > 0 && (
        <div className="inline-fields">
          {options.slice(0, 8).map((row) => (
            <button
              className="app-button-secondary"
              key={row.name}
              onClick={() => {
                onPick(row);
                setOptions([]);
                setQuery("");
              }}
              type="button"
            >
              Add {row.displayName}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function AdditionalCategoriesInput({ reportId, value, onChange }) {
  const rows = Array.isArray(value) ? value : [];
  return (
    <fieldset className="content-score-form">
      <legend>Additional categories ({rows.length} of 9)</legend>
      {rows.length ? (
        <div className="inline-fields">
          {rows.map((row) => (
            <button
              aria-label={`Remove ${row.displayName || row.name}`}
              className="app-button-secondary"
              key={row.name}
              onClick={() => onChange(rows.filter((item) => item.name !== row.name))}
              type="button"
            >
              {row.displayName || row.name} ×
            </button>
          ))}
        </div>
      ) : (
        <p className="quiet-note">No additional categories yet.</p>
      )}
      {rows.length < 9 && (
        <CategorySearch
          label="Find a category to add"
          onPick={(row) => !rows.some((item) => item.name === row.name) && onChange([...rows, row])}
          reportId={reportId}
        />
      )}
      <p className="quiet-note">
        Add every category that describes a main service, and remove ones that don&apos;t fit. Your primary category
        stays as it is.
      </p>
    </fieldset>
  );
}

function ValueInput({ field, holidays, value, onChange, reportId, location }) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState([]);
  if (field === "specialHours") return <SpecialHoursInput holidays={holidays} onChange={onChange} value={value} />;
  if (field === "attributes")
    return <AttributesInput location={location} onChange={onChange} reportId={reportId} value={value} />;
  if (field === "additionalCategories")
    return <AdditionalCategoriesInput onChange={onChange} reportId={reportId} value={value} />;
  if (field === "links")
    return <LinksInput location={location} onChange={onChange} reportId={reportId} value={value} />;
  if (field === "bookingLink")
    return <BookingLinkInput location={location} onChange={onChange} reportId={reportId} value={value} />;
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
      <h3>
        Edit your Business Profile <HelpLink article="business-profile" label="Business Profile" />
      </h3>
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
                  <BusyButton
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
                  </BusyButton>{" "}
                  <BusyButton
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
                  </BusyButton>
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
          holidays={first?.holidays}
          location={locations[0] || ""}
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
        <BusyButton className="app-button-secondary" disabled={busy === "preview" || !locations.length} type="submit">
          {busy === "preview" ? "Checking…" : "Preview the change"}
        </BusyButton>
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
          <BusyButton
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
          </BusyButton>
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
                    <BusyButton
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
                    </BusyButton>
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
