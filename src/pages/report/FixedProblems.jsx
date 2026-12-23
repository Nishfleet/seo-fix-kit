import { Fragment, useState } from "react";
import { formatCount } from "../../lib/format.js";

const SEVERITY_LABELS = { critical: "Critical", warning: "Warning", notice: "Notice" };
const pagesWord = (value) => `${formatCount(value)} ${value === 1 ? "page" : "pages"}`;

/** @param {{ problems: Array<{ title: string, severity: string, pages: number, shownPages: string[] }> }} props */
export function FixedProblems({ problems }) {
  const [open, setOpen] = useState("");
  return (
    <table className="nl-table rnl-issue-table rnl-fixed-table">
      <caption className="sr-only">Problems fixed since the last check, one row per problem</caption>
      <thead>
        <tr>
          <th scope="col">Problem</th>
          <th scope="col">Severity</th>
          <th className="nl-num" scope="col">
            Fixed on
          </th>
        </tr>
      </thead>
      <tbody>
        {problems.map((problem) => {
          const expanded = open === problem.title;
          const id = `fixed-${problem.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
          return (
            <Fragment key={problem.title}>
              <tr aria-current={expanded ? "true" : undefined} className={problem.severity}>
                <th scope="row">
                  <button
                    aria-controls={id}
                    aria-expanded={expanded}
                    className="rnl-check-toggle"
                    onClick={() => setOpen(expanded ? "" : problem.title)}
                    type="button"
                  >
                    <span aria-hidden="true" className="rnl-check-caret" />
                    {problem.title}
                  </button>
                </th>
                <td className="rnl-row-sev">
                  <i aria-hidden="true" />
                  {SEVERITY_LABELS[problem.severity] || "–"}
                </td>
                <td className="nl-num">{pagesWord(problem.pages)}</td>
              </tr>
              {expanded && (
                <tr className="rnl-check-detail" id={id}>
                  <td colSpan={3}>
                    <ul className="rnl-fixed-pages">
                      {problem.shownPages.map((page, index) => (
                        <li key={`${page}-${index}`}>{page}</li>
                      ))}
                    </ul>
                    {problem.pages > problem.shownPages.length && (
                      <p className="nl-caption">{`and ${pagesWord(problem.pages - problem.shownPages.length)} more`}</p>
                    )}
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
