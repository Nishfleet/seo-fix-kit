export const GBP_DAYS = Object.freeze(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]);
export const GBP_EDIT_FIELDS = Object.freeze({
  description: "Description",
  websiteUri: "Website",
  regularHours: "Opening hours",
  specialHours: "Holiday hours",
  attributes: "Attributes",
  primaryCategory: "Primary category",
  services: "Services",
  photo: "Photo"
});
export const GBP_DESCRIPTION_MAX = 750;
export const GBP_EDIT_READ_MASK =
  "name,title,websiteUri,regularHours,specialHours,categories,profile,serviceItems,metadata";
const MAX_SPECIAL_DAYS = 30;
const MAX_ATTRIBUTES = 40;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_SERVICES = 30;
const MAX_ADDITIONAL_CATEGORIES = 9;
const MASKS = {
  description: "profile.description",
  websiteUri: "websiteUri",
  regularHours: "regularHours",
  specialHours: "specialHours",
  primaryCategory: "categories",
  services: "serviceItems"
};
const TIME = /^([01]\d|2[0-4]):([0-5]\d)$/;

function webUrl(value, protocols = ["https:", "http:"]) {
  try {
    const url = new URL(String(value || "").trim());
    return protocols.includes(url.protocol) && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

const time = (text) => {
  const [, hours, minutes] = String(text).match(TIME) || [];
  return { hours: Number(hours), minutes: Number(minutes) };
};

function cleanHours(days) {
  if (!days || typeof days !== "object") return { error: "Set the hours for each day." };
  const periods = [];
  for (const day of GBP_DAYS) {
    const row = days[day];
    if (!row || row.closed) continue;
    if (!TIME.test(String(row.open)) || !TIME.test(String(row.close)))
      return { error: `Use 24-hour times like 09:00 for ${day.toLowerCase()}.` };
    const open = time(row.open);
    const close = time(row.close);
    const overnight = close.hours * 60 + close.minutes <= open.hours * 60 + open.minutes;
    periods.push({
      openDay: day,
      openTime: open,
      closeDay: overnight ? GBP_DAYS[(GBP_DAYS.indexOf(day) + 1) % 7] : day,
      closeTime: close
    });
  }
  return { value: { periods } };
}

const dateParts = (text) => {
  const [, year, month, day] = String(text).match(DATE) || [];
  return { year: Number(year), month: Number(month), day: Number(day) };
};
const isoDate = (parts) =>
  `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;

function cleanSpecialHours(rows, now) {
  if (!Array.isArray(rows) || !rows.length) return { error: "Add at least one date." };
  if (rows.length > MAX_SPECIAL_DAYS) return { error: `Set up to ${MAX_SPECIAL_DAYS} dates at a time.` };
  const today = new Date(now).toISOString().slice(0, 10);
  const yearOut = new Date(now + 366 * 86_400_000).toISOString().slice(0, 10);
  const periods = [];
  const seen = new Set();
  for (const row of rows) {
    const date = String(row?.date || "");
    if (!DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)))
      return { error: "Pick a date for each row." };
    if (date < today || date > yearOut) return { error: "Pick dates from today up to a year ahead." };
    if (seen.has(date)) return { error: `${date} is listed twice.` };
    seen.add(date);
    const startDate = dateParts(date);
    if (row.closed) {
      periods.push({ startDate, closed: true });
      continue;
    }
    if (!TIME.test(String(row.open)) || !TIME.test(String(row.close)))
      return { error: `Use 24-hour times like 09:00 for ${date}.` };
    const open = time(row.open);
    const close = time(row.close);
    const overnight = close.hours * 60 + close.minutes <= open.hours * 60 + open.minutes;
    const next = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    periods.push({ startDate, openTime: open, ...(overnight ? { endDate: dateParts(next) } : {}), closeTime: close });
  }
  return { value: periods.sort((a, b) => isoDate(a.startDate).localeCompare(isoDate(b.startDate))) };
}

function cleanAttributes(values) {
  const entries = Object.entries(values && typeof values === "object" ? values : {});
  if (!entries.length) return { error: "Change at least one attribute." };
  if (entries.length > MAX_ATTRIBUTES) return { error: `Change up to ${MAX_ATTRIBUTES} attributes at a time.` };
  const value = {};
  for (const [name, setting] of entries) {
    if (!/^attributes\/[a-z0-9_]{2,100}$/.test(name)) return { error: "Pick attributes from Google's list." };
    if (![true, false, null].includes(setting)) return { error: "Set each attribute to yes, no or not set." };
    value[name] = setting;
  }
  return { value };
}

export function cleanGbpEdit(input = {}, now = Date.now()) {
  const field = String(input.field || "");
  if (!Object.hasOwn(GBP_EDIT_FIELDS, field)) return { error: "Pick a field to change." };
  if (field === "description") {
    const text = String(input.value || "")
      .replace(/\r\n/g, "\n")
      .trim();
    if (!text) return { error: "Write the description first." };
    if (text.length > GBP_DESCRIPTION_MAX)
      return { error: `Keep the description to ${GBP_DESCRIPTION_MAX} characters.` };
    if (/https?:\/\/|www\.|<[a-z]/i.test(text))
      return { error: "Google removes descriptions with links or HTML in them." };
    return { edit: { field, value: text } };
  }
  if (field === "websiteUri") {
    const url = webUrl(input.value);
    return url ? { edit: { field, value: url } } : { error: "Use a full web address, like https://example.com/." };
  }
  if (field === "regularHours") {
    const hours = cleanHours(input.value);
    return hours.error ? hours : { edit: { field, value: hours.value } };
  }
  if (field === "specialHours") {
    const special = cleanSpecialHours(input.value, now);
    return special.error ? special : { edit: { field, value: special.value } };
  }
  if (field === "attributes") {
    const attributes = cleanAttributes(input.value);
    return attributes.error ? attributes : { edit: { field, value: attributes.value } };
  }
  if (field === "primaryCategory") {
    const name = String(input.value?.name || input.value || "");
    if (!/^categories\/gcid:[a-z0-9_]{2,80}$/.test(name)) return { error: "Pick a category from Google's list." };
    return {
      edit: { field, value: { name, displayName: String(input.value?.displayName || "").slice(0, 120) } }
    };
  }
  if (field === "services") {
    const names = [
      ...new Set(
        (Array.isArray(input.value) ? input.value : String(input.value || "").split("\n"))
          .map((name) => String(name).trim().slice(0, 140))
          .filter(Boolean)
      )
    ];
    if (!names.length) return { error: "List at least one service." };
    if (names.length > MAX_SERVICES) return { error: `List up to ${MAX_SERVICES} services.` };
    return { edit: { field, value: names } };
  }
  const url = webUrl(input.value, ["https:"]);
  return url ? { edit: { field, value: url } } : { error: "The photo must be a full https:// address." };
}

const pick = (location, field) => {
  if (field === "description") return { profile: { description: String(location?.profile?.description || "") } };
  if (field === "primaryCategory") return { categories: location?.categories || {} };
  if (field === "services") return { serviceItems: location?.serviceItems || [] };
  if (field === "specialHours")
    return { specialHours: { specialHourPeriods: location?.specialHours?.specialHourPeriods || [] } };
  if (field === "attributes") return { attributes: location?.attributes || [] };
  return { [field]: location?.[field] ?? (field === "regularHours" ? { periods: [] } : "") };
};

export function gbpEditPlan(edit, location) {
  const before = pick(location, edit.field);
  let after;
  if (edit.field === "description") after = { profile: { description: edit.value } };
  else if (edit.field === "websiteUri") after = { websiteUri: edit.value };
  else if (edit.field === "regularHours") after = { regularHours: edit.value };
  else if (edit.field === "specialHours") {
    const changed = new Set(edit.value.map((row) => isoDate(row.startDate)));
    const kept = (location?.specialHours?.specialHourPeriods || []).filter(
      (row) => row?.startDate && !changed.has(isoDate(row.startDate))
    );
    after = {
      specialHours: {
        specialHourPeriods: [...kept, ...edit.value].sort((a, b) =>
          isoDate(a.startDate).localeCompare(isoDate(b.startDate))
        )
      }
    };
  } else if (edit.field === "attributes") {
    const names = Object.keys(edit.value);
    const current = (location?.attributes || []).filter((row) => names.includes(row.name));
    return {
      mask: names.join(","),
      before: { attributes: current },
      after: {
        attributes: names
          .filter((name) => edit.value[name] !== null)
          .map((name) => ({ name, valueType: "BOOL", values: [edit.value[name]] }))
      }
    };
  } else if (edit.field === "primaryCategory") {
    const current = location?.categories || {};
    const old = current.primaryCategory;
    const additional = [...(current.additionalCategories || []), ...(old?.name ? [old] : [])]
      .filter((row) => row?.name && row.name !== edit.value.name)
      .filter((row, index, rows) => rows.findIndex((other) => other.name === row.name) === index)
      .slice(0, MAX_ADDITIONAL_CATEGORIES);
    after = {
      categories: {
        primaryCategory: { name: edit.value.name },
        ...(additional.length ? { additionalCategories: additional.map((row) => ({ name: row.name })) } : {})
      }
    };
  } else {
    const kept = (location?.serviceItems || []).filter((item) => !item.freeFormServiceItem);
    const category = location?.categories?.primaryCategory?.name || "";
    after = {
      serviceItems: [
        ...kept,
        ...edit.value.map((name) => ({
          freeFormServiceItem: { category, label: { displayName: name, languageCode: "en" } }
        }))
      ]
    };
  }
  return { mask: MASKS[edit.field], before, after };
}

export const attributeLabel = (name) => {
  const text = String(name || "")
    .replace(/^attributes\//, "")
    .replace(/^(has|is|offers|accepts|requires|welcomes|serves|pay)_/, (prefix) =>
      prefix === "has_" || prefix === "is_" ? "" : prefix
    )
    .replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export function gbpEditSummary(field, value) {
  if (field === "description") return String(value?.profile?.description || "");
  if (field === "websiteUri") return String(value?.websiteUri || "");
  if (field === "regularHours") {
    const periods = value?.regularHours?.periods || [];
    if (!periods.length) return "No hours set";
    const pad = (part) => `${String(part?.hours || 0).padStart(2, "0")}:${String(part?.minutes || 0).padStart(2, "0")}`;
    return periods.map((row) => `${row.openDay.slice(0, 3)} ${pad(row.openTime)}-${pad(row.closeTime)}`).join(", ");
  }
  if (field === "specialHours") {
    const periods = value?.specialHours?.specialHourPeriods || [];
    if (!periods.length) return "No holiday hours set";
    const pad = (part) => `${String(part?.hours || 0).padStart(2, "0")}:${String(part?.minutes || 0).padStart(2, "0")}`;
    return periods
      .map((row) => `${isoDate(row.startDate)} ${row.closed ? "closed" : `${pad(row.openTime)}-${pad(row.closeTime)}`}`)
      .join(", ");
  }
  if (field === "attributes") {
    const rows = value?.attributes || [];
    if (!rows.length) return "Not set";
    return rows
      .map(
        (row) =>
          `${attributeLabel(row.name)}: ${row.values?.[0] === true ? "yes" : row.values?.[0] === false ? "no" : "set"}`
      )
      .join(", ");
  }
  if (field === "primaryCategory") {
    const primary = value?.categories?.primaryCategory;
    return String(primary?.displayName || primary?.name || "");
  }
  if (field === "services")
    return (value?.serviceItems || [])
      .map((item) => item.freeFormServiceItem?.label?.displayName || item.structuredServiceItem?.serviceTypeId || "")
      .filter(Boolean)
      .join(", ");
  return String(value?.photo || "");
}

const FIELD_FOR_MASK = {
  profile: "description",
  "profile.description": "description",
  websiteUri: "websiteUri",
  regularHours: "regularHours",
  specialHours: "specialHours",
  categories: "primaryCategory",
  "categories.primaryCategory": "primaryCategory",
  serviceItems: "services"
};

export function googleUpdateRows(mine, updated) {
  const fields = [
    ...new Set(
      String(updated?.diffMask || "")
        .split(",")
        .map((mask) => FIELD_FOR_MASK[mask.trim()])
        .filter(Boolean)
    )
  ];
  return fields.map((field) => ({
    field,
    label: GBP_EDIT_FIELDS[field],
    mine: gbpEditSummary(field, pick(mine, field)),
    google: gbpEditSummary(field, pick(updated?.location, field))
  }));
}

export function googleUpdatePlan(field, choice, mine, updated) {
  const keep = choice === "mine";
  const source = keep ? mine : updated?.location;
  return { mask: MASKS[field], before: pick(mine, field), after: pick(source, field) };
}

/** @param {any} row @param {{ live?: any, pendingMask?: string }} [context] */
export function editStatus(row, { live = null, pendingMask = "" } = {}) {
  if (row.status !== "applied") return row.status;
  if (row.field === "photo") return "live";
  if (row.field === "attributes") return "applied";
  const mask = MASKS[row.field];
  if (
    String(pendingMask)
      .split(",")
      .some((part) => part.trim() && mask.startsWith(part.trim().split(".")[0]))
  )
    return "in review";
  if (!live) return "applied";
  return gbpEditSummary(row.field, pick(live, row.field)) === gbpEditSummary(row.field, row.after)
    ? "live"
    : "changed on Google";
}
