import { issueArea, openFindings, problemGroups } from "../../shared/fix-order.js";
import { pagesOf, sectionSquares } from "./crawl-map.js";

/** @param {any} report a saved report
 * @returns {{ mapSquares: number[], areas: number }} what its loading shape needs to know before the report arrives,
 *   by the rules the drawn report follows */
export const reportFacts = (report) => ({
  mapSquares: sectionSquares(pagesOf(report)),
  areas: new Set(problemGroups(openFindings(report)).map((group) => issueArea(group.finding))).size
});
