const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

export function shownNextStepOn(row = {}) {
  const day = String(row.next_step_on ?? row.nextStepOn ?? "");
  const at = Date.parse(`${day}T00:00:00Z`);
  if (!DATE.test(day) || !Number.isFinite(at) || dayOf(at) !== day) return "";
  const created = Date.parse(String(row.created_at ?? row.createdAt ?? ""));
  return Number.isFinite(created) && day < dayOf(created) ? "" : day;
}
