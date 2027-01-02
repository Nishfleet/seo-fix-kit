import { safeHostnameLabel } from "../lib/format.js";
import { rememberedReportShape, reportHeightsKey } from "../lib/report-shape.js";
import { heldAt, rememberedHeights } from "../lib/remembered-height.js";
import { Card, Columns, Panel } from "./look/Look.jsx";
import { HostName } from "./look/HostName.jsx";
import { Unseen } from "./Unseen.jsx";

const ROWS = [
  ["Canonical tag points to the staging site", "Critical · Indexing · 2 pages"],
  ["Product schema has no price", "Warning · Structured data · 412 pages"],
  ["Hero image is lazy-loaded, so it paints late", "Warning · Speed · 1 page"],
  ["Blog posts marked noindex by mistake", "Warning · Indexing · 1 page"],
  ["Two or more pages share a title", "Notice · Content · 46 pages"],
  ["Images have no width and height", "Notice · Images · 311 pages"],
  ["Missing meta description", "Notice · Content · 30 pages"]
];

const STAKES = [
  "Your score goes from 00 to 00 once the top 3 fixes are in.",
  "000 pages need a change.",
  "Each problem’s page, the proof and a fix ready to paste, then a check that it worked."
];

/** @description The locked report while it loads: its header, the score card with the problem table, and the unlock
 * card, laid out as the report draws them with typical words unseen. A view the locked report hasn't got also keeps the
 * place of the line that says so.
 * @param {{ label: string, id?: string, view?: string }} props */
export function TeaserShape({ label, id = "", view = "" }) {
  const url = rememberedReportShape(id).listed?.[0];
  const height = rememberedHeights(reportHeightsKey(id)).locked;
  return (
    <div aria-busy="true" aria-label={label} className="report-layout teaser-report rnl-teaser" role="status">
      <div aria-hidden="true" className="nl-skel-teaser nl-unseen" inert>
        <header className="report-header">
          <div className="report-header-main">
            <h1>
              <Unseen>
                <HostName host={url ? safeHostnameLabel(url) : "example-site.com"} />
              </Unseen>
              <span className="rnl-h1-pages">
                {" "}
                <Unseen>00 pages</Unseen>
              </span>
            </h1>
            <p className="report-header-meta">
              <span>
                <Unseen>Checked 26 December 2026</Unseen>
              </span>
            </p>
          </div>
        </header>
        {view && (
          <p className="form-message info">
            <Unseen>{`${view} needs the full report. It opens once the fixes are unlocked.`}</Unseen>
          </p>
        )}
        <Columns
          main={
            <Panel className="rnl-focal">
              <Card className="rnl-hero" style={heldAt(height)} title={<Unseen>Score after the first 3 fixes</Unseen>}>
                <p className="rnl-path-figure">
                  <Unseen>00 → 00</Unseen>
                </p>
                <p className="rnl-hero-facts">
                  <span>
                    <Unseen>7 problems: 1 critical · 3 warnings · 3 notices</Unseen>
                  </span>
                </p>
                <table className="nl-table rnl-teaser-table">
                  <thead>
                    <tr>
                      <th>
                        <Unseen>Problem</Unseen>
                      </th>
                      <th className="rnl-teaser-col">
                        <Unseen>Severity</Unseen>
                      </th>
                      <th className="rnl-teaser-col">
                        <Unseen>Area</Unseen>
                      </th>
                      <th className="nl-num rnl-teaser-col">
                        <Unseen>Pages</Unseen>
                      </th>
                      <th className="nl-num">
                        <Unseen>Gain</Unseen>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ROWS.map(([title, meta]) => (
                      <tr key={title}>
                        <td>
                          <Unseen>{title}</Unseen>
                          <span className="rnl-row-meta">
                            <Unseen>{meta}</Unseen>
                          </span>
                        </td>
                        <td className="rnl-row-sev rnl-teaser-col">
                          <i />
                          <Unseen>Warning</Unseen>
                        </td>
                        <td className="rnl-teaser-col">
                          <Unseen>Structured data</Unseen>
                        </td>
                        <td className="nl-num rnl-teaser-col">
                          <Unseen>000</Unseen>
                        </td>
                        <td className="nl-num">
                          <Unseen>+00</Unseen>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </Panel>
          }
          side={
            <Card fill title={<Unseen>Unlock the fixes</Unseen>}>
              <ul className="rnl-teaser-stakes">
                {STAKES.map((line) => (
                  <li key={line}>
                    <Unseen>{line}</Unseen>
                  </li>
                ))}
              </ul>
              <p className="rnl-teaser-price">
                <strong>
                  <Unseen>$00</Unseen>
                </strong>{" "}
                <Unseen>once, for this report.</Unseen>
              </p>
              <button className="app-button rnl-teaser-buy" type="button">
                <Unseen>Unlock all 7 fixes</Unseen>
              </button>
              {/* eslint-disable-next-line jsx-a11y/anchor-is-valid */}
              <a className="rnl-link">
                <Unseen>Or see plans that unlock every report</Unseen>
              </a>
              <p className="nl-caption">
                <Unseen>We don’t guarantee rankings or traffic.</Unseen>
              </p>
            </Card>
          }
        />
      </div>
    </div>
  );
}
