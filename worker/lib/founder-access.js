import { sha256Hex } from "./security.js";

/** @type {string[]} SHA-256 of the founder's sign-in email (lower case), so the owner gets every paid feature with no plan and no plain address in the code */
const FOUNDER_EMAIL_SHA256 = ["ba5fa6e6efb8c29c64c911fe21fc75bff32c4205ac1462538fb9aa4b27fa31a1"];

/** @param {any} env worker env; FOUNDER_EMAIL_HASHES adds comma-separated SHA-256 hashes
 * @param {string} email a signed-in email
 * @returns {Promise<boolean>} true for the founder's own accounts */
export async function isFounderEmail(env, email) {
  const clean = String(email || "")
    .trim()
    .toLowerCase();
  if (!clean) return false;
  const hashes = new Set([
    ...FOUNDER_EMAIL_SHA256,
    ...String(env?.FOUNDER_EMAIL_HASHES || "")
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean)
  ]);
  return hashes.has(await sha256Hex(clean));
}

/** @param {any} env worker env
 * @param {string} ownerEmail the account the access or stored row belongs to
 * @param {unknown} accessMode a session's access mode, or one stored on a schedule, site or export row
 * @returns {Promise<boolean>} founder access only when the owner is a founder account today, whatever was stored */
export async function hasFounderAccess(env, ownerEmail, accessMode) {
  return accessMode === "founder-override" && (await isFounderEmail(env, ownerEmail));
}

/** @param {any} env worker env
 * @param {string} table a table with owner_email and access_mode columns
 * @returns {Promise<string>} a SQL list literal of that table's founder owners, for a plan filter that can't call isFounderEmail */
export async function founderOwnersSql(env, table) {
  if (!/^[a-z_]+$/.test(table)) return "(NULL)";
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT DISTINCT owner_email FROM ${table} WHERE access_mode = 'founder-override' LIMIT 100`
  ).all();
  const founders = [];
  for (const row of results) if (await isFounderEmail(env, row.owner_email)) founders.push(String(row.owner_email));
  return founders.length ? `(${founders.map((email) => `'${email.replace(/'/g, "''")}'`).join(", ")})` : "(NULL)";
}

/** @param {any} env worker env
 * @param {string} ownerEmail the owner of a stored schedule, site, export or crawl row
 * @param {string} storedMode the access_mode saved on that row
 * @returns {Promise<string>} the stored mode, or "self-serve" when it claims founder access for an owner who isn't a founder */
export async function trustedAccessMode(env, ownerEmail, storedMode) {
  if (storedMode !== "founder-override") return storedMode;
  return (await isFounderEmail(env, ownerEmail)) ? storedMode : "self-serve";
}
