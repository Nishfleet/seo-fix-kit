import { useMemo, useState } from "react";
import { newLookOn } from "../../lib/new-look.js";
import { bandFromCounts, pagesPerSquare } from "../../lib/crawl-band.js";
import {
  Card,
  Columns,
  EmptyState,
  Figure,
  FilterPill,
  LoadingState,
  NoMatches,
  Panel,
  SectionHead,
  Segmented
} from "../../components/look/Look.jsx";
import { ScoreChart } from "../../components/look/ScoreChart.jsx";
import { TrendLine } from "../../components/look/TrendLine.jsx";
import { CrawlBandRows } from "../../components/look/CrawlBand.jsx";

const WEEKS = [
  "29 Sep",
  "6 Oct",
  "13 Oct",
  "20 Oct",
  "27 Oct",
  "3 Nov",
  "10 Nov",
  "17 Nov",
  "24 Nov",
  "1 Dec",
  "8 Dec",
  "15 Dec",
  "22 Dec"
];
const SCORES = [64, 64, 65, 66, 66, 67, 68, 69, 69, 70, 71, 72, 73];
const BEFORE = [61, 62, 62, 63, 63, 63, 64, 64, 64, 64, 64, 64, 64];

const SITES = [
  {
    key: "fernway",
    label: "Fernway Supply",
    pages: 1248,
    critical: 31,
    warning: 84,
    fixed: 140,
    score: 71,
    change: "+13"
  },
  { key: "harbor", label: "Harbor & Pine", pages: 412, critical: 6, warning: 22, fixed: 30, score: 78, change: "+4" },
  { key: "lumen", label: "Lumen Clinic", pages: 186, critical: 0, warning: 9, fixed: 12, score: 88, change: "±0" },
  { key: "orbit", label: "Orbit Bikes", pages: 74, critical: 4, warning: 7, fixed: 0, score: 56, change: "−2" }
];

export default function LookGallery() {
  const on = newLookOn();
  const [range, setRange] = useState("12w");
  const [severity, setSeverity] = useState("");
  const per = pagesPerSquare(Math.max(...SITES.map((site) => site.pages)), 156);
  const rows = useMemo(
    () =>
      SITES.map((site) => ({
        key: site.key,
        label: site.label,
        pages: site.pages,
        losing: site.critical,
        cells: bandFromCounts(site, per),
        meta: (
          <>
            {site.score} <span className={site.change.startsWith("−") ? "nl-bad" : ""}>{site.change}</span>
          </>
        )
      })),
    [per]
  );
  const points = WEEKS.map((label, index) => ({ label, value: SCORES[index] }));
  const compare = WEEKS.map((label, index) => ({ label, value: BEFORE[index] }));
  return (
    <div className="app-page nl-page">
      <h1 className="nl-title">New look: every piece</h1>
      <p className="nl-lede">
        {on
          ? "The new look is on in this browser. Open any page with ?look=old to turn it off."
          : "The new look is off in this browser. Open any page with ?look=new to turn it on."}
      </p>

      <SectionHead title="Main column and side column" />
      <Columns
        main={
          <Panel
            actions={
              <Segmented
                label="Range"
                onChange={setRange}
                options={[
                  { value: "4w", label: "4 weeks" },
                  { value: "12w", label: "12 weeks" },
                  { value: "1y", label: "1 year" }
                ]}
                value={range}
              />
            }
            title="Score over time"
          >
            <Card>
              <div className="nl-figures">
                <Figure change="+4" label="Average score" value="73" />
                <Figure label="Open problems" value="106" />
                <Figure bad change="−2" label="Orbit Bikes" value="56" />
              </div>
              <ScoreChart
                compare={compare}
                compareLabel="12 weeks before"
                domain={[50, 80]}
                label="Average score by week"
                points={points}
              />
            </Card>
          </Panel>
        }
        side={
          <>
            <Card title="Biggest fixes">
              <p className="nl-caption">Three fixes would add 11 points on Fernway Supply.</p>
              <a href="#fixes">See the fixes</a>
            </Card>
            <Card title="Next checks">
              <p className="nl-caption">Harbor &amp; Pine on 23 Dec, Fernway Supply on 24 Dec.</p>
            </Card>
          </>
        }
      />

      <SectionHead title="Crawl-map band" />
      <Panel title="Every page, by site">
        <Card>
          <CrawlBandRows per={per} rows={rows} />
        </Card>
      </Panel>

      <SectionHead
        actions={
          <button className="app-button-secondary" type="button">
            Export
          </button>
        }
        title="Table, pills and trend line"
      />
      <div className="nl-pills">
        <FilterPill
          label="Severity"
          onClear={() => setSeverity("")}
          onClick={() => setSeverity("Critical")}
          value={severity}
        />
        <FilterPill label="Site" />
      </div>
      <table className="nl-table">
        <thead>
          <tr>
            <th scope="col">Site</th>
            <th className="nl-num" scope="col">
              Pages
            </th>
            <th className="nl-num" scope="col">
              Score
            </th>
            <th scope="col">12 weeks</th>
          </tr>
        </thead>
        <tbody>
          {SITES.map((site, index) => (
            <tr key={site.key}>
              <td>{site.label}</td>
              <td className="nl-num">{site.pages.toLocaleString("en-GB")}</td>
              <td className="nl-num">{site.score}</td>
              <td>
                <TrendLine
                  bad={site.change.startsWith("−")}
                  values={SCORES.map((value) => value - index * 3 + (index === 3 ? -index : 0))}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <SectionHead title="Empty, loading and no matches" />
      <Panel>
        <Card title="Empty">
          <EmptyState
            action={
              <button className="app-button" type="button">
                Add a site
              </button>
            }
            art="site"
            text="Add a site, then verify it, and you can turn on weekly checks."
            title="No sites yet"
          />
        </Card>
        <Card title="Loading">
          <LoadingState label="Loading scores" />
        </Card>
        <Card title="No matches">
          <NoMatches
            actions={
              <button className="app-button-secondary" type="button">
                Clear all
              </button>
            }
            title="No problems match these filters."
          />
        </Card>
      </Panel>
    </div>
  );
}
