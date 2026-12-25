import { affectedUrls } from "./issue-list.js";
import { openFindings, toFixList } from "./fix-order.js";

const META_PROBLEM =
  /^(Missing or weak title|Long title|Duplicate title|Missing meta description|Meta description needs tightening|Duplicate meta descriptions)|share (a|the same) title/i;
const ALT_PROBLEM = /^Images missing alt|images? (have|has) no alt/i;

/** @param {any} report
 * @returns {{ metaPages: number, altPages: number }} how many pages the report's problem list flags for a weak or
 *   missing title or description, and for images with no alt text: the same problems, on the same pages, that the To
 *   fix list and the Repair board show, so the AI-written fixes block never disagrees with them. A problem found on
 *   the site as a whole, with no page of its own, counts as one page. */
export function aiFixNeedsOnBoard(report = {}) {
  const issues = openFindings(report);
  /** @param {RegExp} pattern */
  const pagesFor = (pattern) => {
    const pages = new Set();
    let sitewide = 0;
    for (const group of toFixList(report).filter((item) => pattern.test(item.key))) {
      const urls = affectedUrls(group.finding, issues);
      if (!urls.length) sitewide += 1;
      for (const url of urls) pages.add(url);
    }
    return pages.size + sitewide;
  };
  return { metaPages: pagesFor(META_PROBLEM), altPages: pagesFor(ALT_PROBLEM) };
}
