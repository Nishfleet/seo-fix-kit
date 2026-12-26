import {
  GBP_DAYS,
  GBP_EDIT_FIELDS,
  GBP_EDIT_READ_MASK,
  cleanGbpEdit,
  editStatus,
  gbpEditPlan,
  gbpEditSummary,
  googleUpdatePlan,
  googleUpdateRows
} from "../../shared/gbp-edits.js";
import * as googleApi from "./google.js";
import { cleanText, parseJson } from "./text.js";
import { upcomingHolidays } from "../../shared/public-holidays.js";
import { linkAttributeValues } from "../../shared/profile-actions.js";
import { BUSINESS_PROFILE, pausedWriteHold } from "./fix-apply-controls.js";

/** @typedef {any} GbpLocation A Business Profile location as Google's Business Information API sends it (vendor JSON) */
/** @typedef {{ hours?: number, minutes?: number }} GbpTime */
/** @typedef {import("../../shared/gbp-edits").GbpEdit} GbpEdit A cleaned edit from cleanGbpEdit */
/** @typedef {{ error: string, edit?: undefined } | { error?: undefined, edit: GbpEdit }} CleanedGbpEdit */
/** @typedef {{ mask?: string, before?: any, after?: any }} GbpEditPlan A plan from shared/gbp-edits.js: before and after are partial Google location bodies */
/** @typedef {any} GbpJson Part of a Google Business Profile payload (vendor JSON) */
/** @typedef {{ edit?: Record<string, unknown>, locations?: unknown, expectedBefore?: Record<string, unknown> | null }} GbpEditBody A preview or apply request body */
/** @typedef {typeof googleApi} GoogleApi */
/** @typedef {{ google?: GoogleApi, now?: number }} GbpEditOptions */
/** @typedef {{ id: string, owner_email: string, site: string, location: string, location_title: string, field: string, source: string, mask: string, before_json: string, after_json: string, media_name: string | null, status: string, error: string | null, created_at: string, undone_at: string | null }} GbpEditRow A gbp_edits row */
/** @typedef {{ id: string, location: string, location_title: string, field: string, source: string, before: any, after: any, status: string, error?: string | null, created_at: string, undone_at?: string | null }} LoggedGbpEdit */
/** @typedef {{ id: string, owner_email: string, site: string, location: string, location_title: string, field: string, source: string, mask: string, before: any, after: any, media_name?: string, status: string, error?: string, created_at: string }} NewGbpEdit */
/** @typedef {{ ownerEmail: string, site: unknown, source: string, now: number }} SendContext */

const MAX_LOCATIONS_PER_EDIT = 50;
const STATUS_LOOKUPS = 10;
const RECENT_MS = 14 * 86_400_000;

/** @param {Env} env */
async function refuseWhilePaused(env) {
  const hold = await pausedWriteHold(env, BUSINESS_PROFILE.provider, BUSINESS_PROFILE.label);
  if (hold) throw new GbpEditError(hold.error, hold.status);
}

export class GbpEditError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** @param {unknown} site */
const bare = (site) =>
  String(site || "")
    .toLowerCase()
    .replace(/^www\./, "");

/** @param {GbpTime | undefined} part */
const hhmm = (part) => `${String(part?.hours || 0).padStart(2, "0")}:${String(part?.minutes || 0).padStart(2, "0")}`;

/** @param {GbpLocation} location */
function hoursForm(location) {
  const days = Object.fromEntries(GBP_DAYS.map((day) => [day, { closed: true, open: "09:00", close: "17:00" }]));
  /** @param {GbpTime | undefined} part */
  const pad = (part) => `${String(part?.hours || 0).padStart(2, "0")}:${String(part?.minutes || 0).padStart(2, "0")}`;
  for (const period of location?.regularHours?.periods || []) {
    if (!days[period.openDay]?.closed) continue;
    days[period.openDay] = { closed: false, open: pad(period.openTime), close: pad(period.closeTime) };
  }
  return days;
}

/** @param {GbpLocation} location */
function listingView(location) {
  return {
    name: location.name,
    title: cleanText(location.title || "Unnamed location", 160),
    description: String(location.profile?.description || ""),
    websiteUri: String(location.websiteUri || ""),
    hours: hoursForm(location),
    hoursSummary: gbpEditSummary("regularHours", { regularHours: location.regularHours }),
    primaryCategory: {
      name: String(location.categories?.primaryCategory?.name || ""),
      displayName: String(location.categories?.primaryCategory?.displayName || "")
    },
    additionalCategories: (location.categories?.additionalCategories || []).map((/** @type {GbpJson} */ row) => ({
      name: String(row?.name || ""),
      displayName: String(row?.displayName || "")
    })),
    services: gbpEditSummary("services", { serviceItems: location.serviceItems }).split(", ").filter(Boolean),
    specialHours: (location.specialHours?.specialHourPeriods || [])
      .filter((/** @type {GbpJson} */ row) => row?.startDate)
      .map((/** @type {GbpJson} */ row) => ({
        date: `${row.startDate.year}-${String(row.startDate.month).padStart(2, "0")}-${String(row.startDate.day).padStart(2, "0")}`,
        closed: Boolean(row.closed),
        open: hhmm(row.openTime),
        close: hhmm(row.closeTime)
      })),
    hasGoogleUpdated: Boolean(location.metadata?.hasGoogleUpdated),
    holidays: upcomingHolidays(Date.now(), location.storefrontAddress?.regionCode, 60)
  };
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {GoogleApi} google */
async function listingsFor(env, ownerEmail, site, google) {
  const found = await google.businessSiteListings(env, ownerEmail, bare(site));
  if (found.error) throw new GbpEditError(found.error, 409);
  return found;
}

/** @param {GbpLocation[]} listings @param {unknown} names @returns {GbpLocation[]} */
function pickLocations(listings, names) {
  const wanted = new Set((Array.isArray(names) ? names : []).map(String));
  const picked = listings.filter((listing) => wanted.has(listing.name));
  if (!picked.length) throw new GbpEditError("Pick at least one location.");
  return picked.slice(0, MAX_LOCATIONS_PER_EDIT);
}

/** @param {Env} env @param {NewGbpEdit} row */
async function logEdit(env, row) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO gbp_edits (id, owner_email, site, location, location_title, field, source, mask, before_json,
      after_json, media_name, status, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      row.id,
      row.owner_email,
      row.site,
      row.location,
      row.location_title,
      row.field,
      row.source,
      row.mask,
      JSON.stringify(row.before),
      JSON.stringify(row.after),
      row.media_name || "",
      row.status,
      row.error || "",
      row.created_at
    )
    .run();
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site */
async function editRows(env, ownerEmail, site) {
  /** @type {D1Result<GbpEditRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM gbp_edits WHERE owner_email = ? AND site = ? ORDER BY created_at DESC LIMIT 50`
  )
    .bind(ownerEmail, bare(site))
    .all();
  return (rows.results || []).map((row) => ({
    ...row,
    before: parseJson(row.before_json, {}),
    after: parseJson(row.after_json, {})
  }));
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {GbpEditOptions} [options] */
export async function gbpEditorState(env, ownerEmail, site, { google = googleApi, now = Date.now() } = {}) {
  const found = await google.businessSiteListings(env, ownerEmail, bare(site)).catch(
    (error) =>
      /** @type {{ error: string, listings: GbpLocation[], accessToken?: undefined }} */ ({
        error: String(error?.message || "Google didn't answer.")
      })
  );
  const edits = await editRows(env, ownerEmail, site);
  if (found.error)
    return { connected: false, error: found.error, listings: [], edits: edits.map((row) => editView(row)) };
  const recent = new Set(
    edits
      .filter((row) => row.status === "applied" && now - Date.parse(row.created_at) < RECENT_MS)
      .map((row) => row.location)
  );
  const lookups = found.listings
    .filter((listing) => listing.metadata?.hasGoogleUpdated || recent.has(listing.name))
    .slice(0, STATUS_LOOKUPS);
  const updated = new Map(
    await Promise.all(
      lookups.map(
        async (listing) =>
          /** @type {[string, GbpJson]} */ ([
            listing.name,
            await google
              .googleUpdatedBusinessLocation(found.accessToken, listing.name, GBP_EDIT_READ_MASK)
              .catch(() => null)
          ])
      )
    )
  );
  const byName = new Map(found.listings.map((listing) => [listing.name, listing]));
  return {
    connected: true,
    listings: found.listings.map((listing) => ({
      ...listingView(listing),
      googleUpdates: listing.metadata?.hasGoogleUpdated ? googleUpdateRows(listing, updated.get(listing.name)) : []
    })),
    edits: edits.map((row) =>
      editView(row, {
        live: byName.get(row.location),
        pendingMask: updated.get(row.location)?.pendingMask || ""
      })
    )
  };
}

/** @param {LoggedGbpEdit} row @param {{ live?: GbpLocation, pendingMask?: string }} [context] */
function editView(row, context = {}) {
  return {
    id: row.id,
    location: row.location,
    locationTitle: row.location_title,
    field: row.field,
    label: /** @type {Record<string, string>} */ (GBP_EDIT_FIELDS)[row.field] || row.field,
    source: row.source,
    before: row.field === "photo" ? "" : gbpEditSummary(row.field, row.before),
    after: gbpEditSummary(row.field, row.after),
    status: editStatus(row, context),
    error: row.error,
    createdAt: row.created_at,
    undoneAt: row.undone_at
  };
}

/** @param {GoogleApi} google @param {string | undefined} accessToken @param {GbpLocation[]} listings @param {GbpEdit} edit
 * @returns {Promise<GbpLocation[]>} */
async function withAttributes(google, accessToken, listings, edit) {
  if (edit.field === "bookingLink")
    return Promise.all(
      listings.map(async (listing) => ({
        ...listing,
        placeActions: await google.listPlaceActionLinks(accessToken, listing.name)
      }))
    );
  if (!["attributes", "links"].includes(edit.field)) return listings;
  return Promise.all(
    listings.map(async (listing) => ({
      ...listing,
      attributes: await google.readBusinessAttributes(accessToken, listing.name)
    }))
  );
}

/** @param {GoogleApi} google @param {string | undefined} accessToken @param {GbpLocation} listing @param {GbpEditPlan} plan */
async function sendPlaceAction(google, accessToken, listing, plan) {
  const link = plan.after.placeAction;
  if (link.name) return google.patchPlaceActionLink(accessToken, link.name, link);
  const created = await google.createPlaceActionLink(accessToken, listing.name, link);
  if (created?.name) link.name = created.name;
  return created;
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {GbpEditBody | null | undefined} body @param {GbpEditOptions} [options] */
export async function previewGbpEdit(env, ownerEmail, site, body, { google = googleApi, now = Date.now() } = {}) {
  const cleaned = /** @type {CleanedGbpEdit} */ (cleanGbpEdit(body?.edit, now));
  if (!cleaned.edit) throw new GbpEditError(cleaned.error);
  const found = await listingsFor(env, ownerEmail, site, google);
  const picked = await withAttributes(
    google,
    found.accessToken,
    pickLocations(found.listings, body?.locations),
    cleaned.edit
  );
  return picked.map((listing) => {
    if (cleaned.edit.field === "photo")
      return { location: listing.name, title: listing.title, before: "", after: cleaned.edit.value, changed: true };
    const plan = gbpEditPlan(cleaned.edit, listing);
    const before = gbpEditSummary(cleaned.edit.field, plan.before);
    const after = gbpEditSummary(cleaned.edit.field, plan.after);
    return { location: listing.name, title: listing.title, before, after, changed: before !== after };
  });
}

/** @param {Env} env @param {GoogleApi} google @param {string | undefined} accessToken @param {GbpLocation} listing @param {string} field
 * @param {GbpEdit | null} edit @param {GbpEditPlan | null} plan @param {SendContext} context */
async function sendPlan(env, google, accessToken, listing, field, edit, plan, context) {
  /** @type {NewGbpEdit} */
  const row = {
    id: crypto.randomUUID(),
    owner_email: context.ownerEmail,
    site: bare(context.site),
    location: listing.name,
    location_title: cleanText(listing.title || "", 160),
    field,
    source: context.source,
    mask: plan?.mask || "",
    before: plan?.before || {},
    after: plan?.after || { photo: edit?.value || "" },
    status: "applied",
    created_at: new Date(context.now).toISOString()
  };
  const sent = /** @type {GbpEditPlan} */ (plan);
  try {
    if (field === "photo")
      row.media_name = await google.addBusinessPhoto(accessToken, listing, /** @type {GbpEdit} */ (edit).value);
    else if (field === "attributes" || field === "links")
      await google.updateBusinessAttributes(accessToken, listing.name, sent.after.attributes, sent.mask);
    else if (field === "bookingLink") await sendPlaceAction(google, accessToken, listing, sent);
    else await google.patchBusinessLocation(accessToken, listing.name, sent.after, sent.mask);
  } catch (error) {
    row.status = "failed";
    row.error = cleanText(/** @type {Error | undefined} */ (error)?.message || "Google didn't take the change.", 300);
  }
  await logEdit(env, row);
  return editView(row);
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site
 * @param {GbpEditBody | null | undefined} body @param {GbpEditOptions} [options] */
export async function applyGbpEdit(env, ownerEmail, site, body, { google = googleApi, now = Date.now() } = {}) {
  await refuseWhilePaused(env);
  const cleaned = /** @type {CleanedGbpEdit} */ (cleanGbpEdit(body?.edit, now));
  if (!cleaned.edit) throw new GbpEditError(cleaned.error);
  const found = await listingsFor(env, ownerEmail, site, google);
  const results = [];
  const picked = await withAttributes(
    google,
    found.accessToken,
    pickLocations(found.listings, body?.locations),
    cleaned.edit
  );
  /** @type {Record<string, unknown>} */
  const expected = body?.expectedBefore && typeof body.expectedBefore === "object" ? body.expectedBefore : {};
  for (const listing of picked) {
    const plan = cleaned.edit.field === "photo" ? null : gbpEditPlan(cleaned.edit, listing);
    if (
      plan &&
      Object.hasOwn(expected, listing.name) &&
      String(expected[listing.name] ?? "") !== gbpEditSummary(cleaned.edit.field, plan.before)
    ) {
      results.push({
        location: listing.name,
        locationTitle: cleanText(listing.title || "", 160),
        field: cleaned.edit.field,
        label: /** @type {Record<string, string>} */ (GBP_EDIT_FIELDS)[cleaned.edit.field],
        status: "changed",
        error: "This changed on Google since the preview. Preview it again before applying."
      });
      continue;
    }
    results.push(
      await sendPlan(env, google, found.accessToken, listing, cleaned.edit.field, cleaned.edit, plan, {
        ownerEmail,
        site,
        source: "edit",
        now
      })
    );
  }
  return results;
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site
 * @param {{ field?: unknown, choice?: unknown, location?: unknown } | null | undefined} body @param {GbpEditOptions} [options] */
export async function resolveGoogleUpdate(env, ownerEmail, site, body, { google = googleApi, now = Date.now() } = {}) {
  const field = String(body?.field || "");
  const choice = body?.choice === "google" ? "google" : body?.choice === "mine" ? "mine" : "";
  if (
    !choice ||
    !Object.hasOwn(GBP_EDIT_FIELDS, field) ||
    ["photo", "attributes", "links", "bookingLink"].includes(field)
  )
    throw new GbpEditError("Pick keep mine or take Google's.");
  await refuseWhilePaused(env);
  const found = await listingsFor(env, ownerEmail, site, google);
  const [listing] = pickLocations(found.listings, [body?.location]);
  const updated = await google.googleUpdatedBusinessLocation(found.accessToken, listing.name, GBP_EDIT_READ_MASK);
  const plan = googleUpdatePlan(field, choice, listing, updated);
  return sendPlan(env, google, found.accessToken, listing, field, null, plan, {
    ownerEmail,
    site,
    source: choice === "mine" ? "kept-mine" : "took-google",
    now
  });
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {unknown} id @param {GbpEditOptions} [options] */
export async function undoGbpEdit(env, ownerEmail, site, id, { google = googleApi, now = Date.now() } = {}) {
  /** @type {GbpEditRow | null} */
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM gbp_edits WHERE id = ? AND owner_email = ? AND site = ?`)
    .bind(String(id), ownerEmail, bare(site))
    .first();
  if (!row) throw new GbpEditError("That change isn't in the log.", 404);
  if (row.status !== "applied") throw new GbpEditError("Only applied changes can be undone.", 409);
  const found = await listingsFor(env, ownerEmail, site, google);
  const listing = found.listings.find((item) => item.name === row.location);
  if (!listing) throw new GbpEditError("That location is no longer on this Google account.", 409);
  try {
    if (row.field === "photo") await google.deleteBusinessPhoto(found.accessToken, row.media_name);
    else if (row.field === "bookingLink") {
      const before = parseJson(row.before_json, {}).placeAction;
      const after = parseJson(row.after_json, {}).placeAction;
      if (before?.name) await google.patchPlaceActionLink(found.accessToken, before.name, before);
      else if (after?.name) await google.deletePlaceActionLink(found.accessToken, after.name);
    } else if (row.field === "attributes" || row.field === "links")
      await google.updateBusinessAttributes(
        found.accessToken,
        row.location,
        parseJson(row.before_json, {}).attributes || [],
        row.mask
      );
    else await google.patchBusinessLocation(found.accessToken, row.location, parseJson(row.before_json, {}), row.mask);
  } catch (error) {
    throw new GbpEditError(
      cleanText(/** @type {Error | undefined} */ (error)?.message || "Google didn't take the undo.", 300),
      502
    );
  }
  await env.WAITLIST_DB.prepare(`UPDATE gbp_edits SET status = 'undone', undone_at = ? WHERE id = ?`)
    .bind(new Date(now).toISOString(), row.id)
    .run();
  return true;
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {unknown} query @param {{ google?: GoogleApi }} [options] */
export async function searchGbpCategories(env, ownerEmail, site, query, { google = googleApi } = {}) {
  const text = String(query || "").trim();
  if (text.length < 2) return [];
  const found = await listingsFor(env, ownerEmail, site, google);
  const region = String(found.listings[0]?.storefrontAddress?.regionCode || "US");
  return google.searchBusinessCategories(found.accessToken, text, region);
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {unknown} location @param {{ google?: GoogleApi }} [options] */
export async function gbpAttributeOptions(env, ownerEmail, site, location, { google = googleApi } = {}) {
  const found = await listingsFor(env, ownerEmail, site, google);
  const [listing] = pickLocations(found.listings, [location]);
  const [options, current] = await Promise.all([
    google.businessAttributeOptions(found.accessToken, listing.name),
    google.readBusinessAttributes(found.accessToken, listing.name)
  ]);
  const values = new Map(current.map((/** @type {GbpJson} */ row) => [row.name, row.values?.[0]]));
  return options.map((/** @type {GbpJson} */ row) => ({
    ...row,
    value: typeof values.get(row.name) === "boolean" ? values.get(row.name) : null
  }));
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {unknown} location @param {{ google?: GoogleApi }} [options] */
export async function gbpProfileLinks(env, ownerEmail, site, location, { google = googleApi } = {}) {
  const found = await listingsFor(env, ownerEmail, site, google);
  const [listing] = pickLocations(found.listings, [location]);
  const [attributes, placeActions] = await Promise.all([
    google.readBusinessAttributes(found.accessToken, listing.name),
    google.listPlaceActionLinks(found.accessToken, listing.name).catch(() => null)
  ]);
  return { links: linkAttributeValues(attributes), placeActions };
}
