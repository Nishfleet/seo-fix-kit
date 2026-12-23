export const PROPOSAL_NEXT_STEP_DAYS = 14;
export const PROPOSAL_NEXT_STEP_MAX_DAYS = 365;
export const PROPOSAL_ANSWERS = ["yes", "no"];

const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

export function defaultNextStepOn(now = Date.now()) {
  return dayOf(now + PROPOSAL_NEXT_STEP_DAYS * DAY_MS);
}

export function cleanNextStepOn(value, now = Date.now()) {
  const day = String(value || "").trim();
  if (!DATE.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) return defaultNextStepOn(now);
  if (dayOf(Date.parse(`${day}T00:00:00Z`)) !== day) return defaultNextStepOn(now);
  if (day < dayOf(now) || day > dayOf(now + PROPOSAL_NEXT_STEP_MAX_DAYS * DAY_MS)) return null;
  return day;
}

export function liveNextStepOn(value, now = Date.now()) {
  const day = String(value || "").trim();
  if (!DATE.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) return "";
  if (dayOf(Date.parse(`${day}T00:00:00Z`)) !== day || day < dayOf(now)) return "";
  return day;
}

export function followUpDue(row = {}, now = Date.now()) {
  const day = String(row.next_step_on ?? row.nextStepOn ?? "");
  const answer = String(row.answer || "");
  return Boolean(DATE.test(day) && !answer && day < dayOf(now));
}

export function shownNextStepOn(row = {}) {
  const day = String(row.next_step_on ?? row.nextStepOn ?? "");
  const at = Date.parse(`${day}T00:00:00Z`);
  if (!DATE.test(day) || !Number.isFinite(at) || dayOf(at) !== day) return "";
  const created = Date.parse(String(row.created_at ?? row.createdAt ?? ""));
  return Number.isFinite(created) && day < dayOf(created) ? "" : day;
}
