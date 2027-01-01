import { forCount } from "../../../shared/for-count.js";
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** @param {string} evidence what the check saw on the finding's own page
 * @param {string} page that page's path
 * @param {string[]} paths every page with the problem
 */
export function evidenceCopy(evidence = "", page = "", paths = []) {
  const text = String(evidence || "").trim();
  if (paths.length < 2) return { note: text, lead: "" };
  const named = paths.find((path) => new RegExp(`^Seen on ${escaped(path)}\\.(\\s|$)`).test(text));
  const rest = named ? text.slice(`Seen on ${named}.`.length).trim() : text;
  const own = named || page;
  return {
    note: rest ? (own ? `On ${own}: ${rest}` : rest) : "",
    lead: forCount(paths.length, "Seen on 1 page:", `Seen on ${paths.length.toLocaleString("en-US")} pages:`)
  };
}
