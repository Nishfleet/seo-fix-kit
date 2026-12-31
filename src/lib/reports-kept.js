import { forCount } from "../../shared/for-count.js";
export function reportsKeptFor(reports = [], now = Date.now()) {
  const newest = reports.reduce((best, item) => (!best || item.createdAt > best.createdAt ? item : best), null);
  if (!newest?.expiresAt) return "";
  const days = Math.round((Date.parse(newest.expiresAt) - Date.parse(newest.createdAt)) / 86_400_000);
  if (!Number.isFinite(days) || days <= 0) return "";
  const oldest = Math.min(...reports.map((item) => Date.parse(item.createdAt)).filter(Number.isFinite));
  if (oldest < now - (days + 1) * 86_400_000) return "";
  if (days > 300) return "New reports are kept for 12 months.";
  return forCount(
    days >= 25 && days <= 40 ? 30 : days,
    "New reports are kept for 1 day.",
    `New reports are kept for ${days >= 25 && days <= 40 ? 30 : days} days.`
  );
}
