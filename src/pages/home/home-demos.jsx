import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { hostParts } from "../../lib/new-look.js";
import { BrandTile } from "../../components/BrandTile.jsx";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export const EXAMPLE_HOST = "fernwaysupply.example";

const FIX_FIRST = [
  {
    title: "Product schema has no price",
    severity: "critical",
    label: "Critical",
    area: "Structured data",
    pages: 412,
    gain: 5
  },
  {
    title: "Canonical tag points to the staging site",
    severity: "critical",
    label: "Critical",
    area: "Indexing",
    pages: 64,
    gain: 4
  },
  {
    title: "Hero image is lazy-loaded, so it paints late",
    severity: "warning",
    label: "Warning",
    area: "Performance",
    pages: 64,
    gain: 2
  }
];

const THEN = [
  {
    title: "Blog posts marked noindex by mistake",
    severity: "critical",
    label: "Critical",
    area: "Indexing",
    pages: 8,
    gain: 2
  },
  {
    title: "Breadcrumb schema is invalid",
    severity: "warning",
    label: "Warning",
    area: "Structured data",
    pages: 286,
    gain: 2
  }
];

const LOST = [
  { area: "Structured data", points: 9 },
  { area: "Indexing", points: 8 },
  { area: "Performance", points: 6 },
  { area: "Content", points: 4 },
  { area: "Links", points: 2 }
];

const NAV = ["Home", "Reports", "Sites", "AI visibility", "Clients"];

function ReportRow({ row, number = 0 }) {
  return (
    <tr>
      <td className="rw-n">{number ? <span>{number}</span> : null}</td>
      <td className="rw-title">
        {row.title}
        <span className="rw-meta">
          {row.area} · {row.pages.toLocaleString("en-US")} pages
        </span>
      </td>
      <td className="rw-sevcol">
        <i className={`rw-sev rw-sev-${row.severity}`} />
        {row.label}
      </td>
      <td className="rw-area">{row.area}</td>
      <td className="rw-num rw-pages">{row.pages.toLocaleString("en-US")}</td>
      <td className="rw-num">+{row.gain}</td>
    </tr>
  );
}

export function ReportWindow() {
  return (
    <figure className="report-window" aria-labelledby="report-window-caption">
      <div className="report-window-frame" aria-hidden="true">
        <div className="rw-side">
          <span className="rw-brand">
            <BrandTile size={18} />
            SEO Fix Kit
          </span>
          {NAV.map((item) => (
            <span className={item === "Reports" ? "is-active" : undefined} key={item}>
              {item}
            </span>
          ))}
        </div>
        <div className="rw-main">
          <p className="rw-crumbs">Reports / {EXAMPLE_HOST}</p>
          <div className="rw-head">
            <div>
              <p className="rw-host">
                {EXAMPLE_HOST} <span>1,248 pages</span>
              </p>
              <p className="rw-meta">Checked 7 December · next check 14 December · compared with 30 November</p>
            </div>
            <span className="rw-button">Download fix files</span>
          </div>
          <div className="rw-overview">
            <div className="rw-panel">
              <div className="rw-card">
                <p className="rw-cap">Score</p>
                <p className="rw-fig">
                  71 <span>/100 · +3 since 30 November</span>
                </p>
              </div>
              <div className="rw-card">
                <p className="rw-cap">Open problems</p>
                <p className="rw-fig">
                  34 <span>6 critical · 13 warnings · 15 notices</span>
                </p>
              </div>
              <div className="rw-card rw-card-wide">
                <p className="rw-cap">After the first three fixes</p>
                <p className="rw-fig">71 → 82</p>
                <div className="rw-path">
                  <i style={{ width: "71%" }} />
                  <i className="rw-step" style={{ width: "5%" }} />
                  <i className="rw-step rw-step-2" style={{ width: "4%" }} />
                  <i className="rw-step rw-step-3" style={{ width: "2%" }} />
                </div>
              </div>
            </div>
            <div className="rw-lost">
              <p className="rw-lost-title">Where points are lost</p>
              {LOST.map(({ area, points }) => (
                <p className="rw-lost-row" key={area}>
                  <span>{area}</span>
                  <i style={{ "--w": `${(points / 9) * 100}%` }} />
                  <span>−{points}</span>
                </p>
              ))}
            </div>
          </div>
          <p className="rw-tabs">
            <span className="is-active">
              To fix <em>34</em>
            </span>
            <span>
              Fixed <em>12</em>
            </span>
            <span>
              Pages <em>1,248</em>
            </span>
            <span>History</span>
          </p>
          <table className="rw-table">
            <thead>
              <tr>
                <th />
                <th>Problem</th>
                <th className="rw-sevcol">Severity</th>
                <th className="rw-area">Area</th>
                <th className="rw-num rw-pages">Pages</th>
                <th className="rw-num">Gain</th>
              </tr>
            </thead>
            <tbody>
              <tr className="rw-group">
                <td colSpan={6}>Fix these first · +11 points</td>
              </tr>
              {FIX_FIRST.map((row, index) => (
                <ReportRow key={row.title} number={index + 1} row={row} />
              ))}
              <tr className="rw-group">
                <td colSpan={6}>Then</td>
              </tr>
              {THEN.map((row) => (
                <ReportRow key={row.title} row={row} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <figcaption id="report-window-caption">
        Example report for an example shop: 34 problems on 1,248 pages, ranked so the first three fixes take the score
        from 71 to 82.
      </figcaption>
    </figure>
  );
}

const SECTIONS = [
  { path: "/products", pages: 412, mix: { critical: 412 }, seed: 11 },
  { path: "/blog", pages: 286, mix: { critical: 6, warning: 90, notice: 60, fixed: 30, ok: 100 }, seed: 23 },
  { path: "/guides", pages: 182, mix: { warning: 10, notice: 40, fixed: 25, ok: 107 }, seed: 37 },
  { path: "/help", pages: 118, mix: { warning: 95, notice: 10, ok: 13 }, seed: 41 },
  { path: "/stores", pages: 96, mix: { warning: 10, notice: 30, ok: 56 }, seed: 53 },
  { path: "/collections", pages: 64, mix: { critical: 64 }, seed: 67 },
  { path: "Other", pages: 90, mix: { critical: 2, warning: 24, notice: 22, fixed: 4, ok: 38 }, seed: 71 }
];

const LEGEND = [
  { key: "critical", label: "Critical", before: 484, after: 72 },
  { key: "warning", label: "Warning", before: 229, after: 229 },
  { key: "notice", label: "Notices only", before: 162, after: 162 },
  { key: "fixed", label: "Fixed since last audit", before: 59, after: 471 },
  { key: "ok", label: "No problems", before: 314, after: 314 }
];

const FIXED_SECTION = 0;
const SCORE_BEFORE = 71;
const SCORE_AFTER = 76;
const LOOP = { ship: 1300, sweepStart: 1900, sweepEnd: 3700, rerun: 3900, rewind: 8600, end: 9400 };
const PITCH = 7;
const SQUARE = 6;
const DESKTOP_COLUMNS = 57;

function shuffled(items, seed) {
  let state = seed;
  const random = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
  const list = [...items];
  for (let index = list.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [list[index], list[swap]] = [list[swap], list[index]];
  }
  return list;
}

const SQUARES = SECTIONS.map((section) =>
  shuffled(
    Object.entries(section.mix).flatMap(([status, count]) => Array.from({ length: count }, () => status)),
    section.seed
  )
);

const easeInOut = (value) => (value < 0.5 ? 2 * value * value : 1 - Math.pow(-2 * value + 2, 2) / 2);
const between = (time, from, to) => Math.min(1, Math.max(0, (time - from) / (to - from)));
const lerp = (from, to, amount) => Math.round(from + (to - from) * amount);

function progressAt(time) {
  if (time >= LOOP.rewind) return 1 - easeInOut(between(time, LOOP.rewind, LOOP.end));
  return easeInOut(between(time, LOOP.sweepStart, LOOP.sweepEnd));
}

function readColours(node) {
  const colours = {};
  for (const key of ["critical", "warning", "notice", "fixed", "ok"]) {
    const probe = document.createElement("span");
    probe.style.cssText = `color: var(--map-${key}); transition: none; display: none`;
    node.appendChild(probe);
    colours[key] = getComputedStyle(probe).color;
    probe.remove();
  }
  return colours;
}

function showText(node, value) {
  if (node && node.textContent !== value) node.textContent = value;
}

function drawSection(canvas, squares, colours, fixedCount) {
  const width = canvas.clientWidth;
  if (!width) return;
  const columns = Math.max(1, Math.floor((width + PITCH - SQUARE) / PITCH));
  const rows = Math.ceil(squares.length / columns);
  const height = rows * PITCH - (PITCH - SQUARE);
  const ratio = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.height = `${height}px`;
  }
  const context = canvas.getContext("2d");
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  squares.forEach((status, index) => {
    context.fillStyle = colours[index < fixedCount ? "fixed" : status];
    context.fillRect((index % columns) * PITCH, Math.floor(index / columns) * PITCH, SQUARE, SQUARE);
  });
}

export function CrawlDemo() {
  const root = useRef(null);
  const canvases = useRef([]);
  const scoreRef = useRef(null);
  const countRefs = useRef({});
  const colours = useRef(null);
  const progress = useRef(1);
  const drawn = useRef([]);
  const [stage, setStage] = useState("done");
  const [paused, setPaused] = useState(false);
  const [still, setStill] = useState(false);
  const [allRows, setAllRows] = useState(false);

  const paint = (amount) => {
    progress.current = amount;
    if (!colours.current) return;
    SQUARES.forEach((squares, index) => {
      const canvas = canvases.current[index];
      const fixed = index === FIXED_SECTION ? Math.round(amount * squares.length) : 0;
      if (!canvas || drawn.current[index] === fixed) return;
      drawn.current[index] = fixed;
      drawSection(canvas, squares, colours.current, fixed);
    });
    showText(scoreRef.current, String(lerp(SCORE_BEFORE, SCORE_AFTER, amount)));
    for (const item of LEGEND)
      showText(countRefs.current[item.key], lerp(item.before, item.after, amount).toLocaleString("en-US"));
  };

  useIsoLayoutEffect(() => {
    const node = root.current;
    colours.current = readColours(node);
    paint(1);
    const observer = new ResizeObserver(() => {
      drawn.current = [];
      paint(progress.current);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => setStill(motion.matches);
    onMotion();
    motion.addEventListener("change", onMotion);
    return () => motion.removeEventListener("change", onMotion);
  }, []);

  useEffect(() => {
    if (still || paused) {
      paint(1);
      return undefined;
    }
    let frame = 0;
    let timer = 0;
    let visible = false;
    let started = 0;
    let lastStage = "";
    const tick = (now) => {
      if (!started) started = now;
      const time = (now - started) % LOOP.end;
      const next =
        time >= LOOP.rerun && time < LOOP.rewind
          ? "done"
          : time >= LOOP.ship && time < LOOP.rewind
            ? "shipped"
            : "open";
      if (next !== lastStage) {
        lastStage = next;
        setStage(next);
      }
      paint(progressAt(time));
      const moving = (time >= LOOP.sweepStart && time < LOOP.sweepEnd) || time >= LOOP.rewind;
      const change = [LOOP.ship, LOOP.sweepStart, LOOP.rerun, LOOP.rewind, LOOP.end].find((at) => at > time);
      if (moving) frame = requestAnimationFrame(tick);
      else timer = window.setTimeout(() => (frame = requestAnimationFrame(tick)), change - time);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting === visible) return;
        visible = entry.isIntersecting;
        stop();
        if (visible) {
          started = 0;
          frame = requestAnimationFrame(tick);
        }
      },
      { threshold: 0.35 }
    );
    observer.observe(root.current);
    return () => {
      observer.disconnect();
      stop();
    };
  }, [still, paused]);

  const shown = still || paused ? "done" : stage;

  return (
    <figure
      className="crawl-demo"
      ref={root}
      data-stage={shown}
      data-rows={allRows ? "all" : undefined}
      aria-labelledby="crawl-demo-summary"
    >
      <p className="sr-only" id="crawl-demo-summary">
        Crawl map of an example shop, {EXAMPLE_HOST}: 1,248 pages in seven sections. All 412 product pages had the same
        critical problem. One change to the product template fixed it, and the rerun found all 412 fixed. The score went
        from 71 to 76.
      </p>
      <div className="crawl-demo-card">
        <div className="crawl-demo-head" aria-hidden="true">
          <div>
            <p className="crawl-demo-host">
              {hostParts(EXAMPLE_HOST).map((part, index) => (
                <Fragment key={index}>
                  {index > 0 && <wbr />}
                  {part}
                </Fragment>
              ))}
            </p>
            <p className="crawl-demo-meta">1,248 pages · example site</p>
          </div>
          <p className="crawl-demo-score">
            <span className="crawl-demo-delta">{SCORE_BEFORE} →</span>
            <strong ref={scoreRef}>{SCORE_AFTER}</strong>
          </p>
        </div>
        <div className="crawl-demo-map" aria-hidden="true">
          {SECTIONS.map((section, index) => (
            <div className="crawl-demo-row" key={section.path}>
              <p>
                <code>{section.path}</code>
                <span>{section.pages} pages</span>
              </p>
              <canvas
                ref={(node) => {
                  canvases.current[index] = node;
                }}
                style={{ height: `${Math.ceil(section.pages / DESKTOP_COLUMNS) * PITCH - 1}px` }}
              />
            </div>
          ))}
        </div>
        <ul className="crawl-demo-legend" aria-hidden="true">
          {LEGEND.map((item) => (
            <li key={item.key}>
              <i className={`crawl-key crawl-key-${item.key}`} />
              {item.label}{" "}
              <strong
                ref={(node) => {
                  countRefs.current[item.key] = node;
                }}
              >
                {item.after.toLocaleString("en-US")}
              </strong>
            </li>
          ))}
        </ul>
        <div className="crawl-demo-fix">
          <p className="crawl-demo-fix-title" aria-hidden="true">
            Add the price to the product schema
            <span className="crawl-demo-badge">{shown === "open" ? "Fix ready" : "Shipped"}</span>
          </p>
          <pre aria-label="Fix code" role="region">
            <code>
              <span className="crawl-demo-file">sections/main-product.liquid</span>
              {"\n"}
              <ins>
                + &quot;price&quot;: &quot;{"{{"} product.price | money_without_currency {"}}"}&quot;,
              </ins>
              {"\n"}
              <ins>
                + &quot;priceCurrency&quot;: &quot;{"{{"} cart.currency.iso_code {"}}"}&quot;,
              </ins>
            </code>
          </pre>
        </div>
        <p className="crawl-demo-rerun" aria-hidden="true">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="m3.5 8.5 3 3 6-7" />
          </svg>
          <span>
            <strong>Rerun, 14 December:</strong> 412 of 412 product pages fixed. Score +5.
          </span>
        </p>
      </div>
      <figcaption>
        <button type="button" className="crawl-demo-more" aria-expanded={allRows} onClick={() => setAllRows(!allRows)}>
          {allRows ? "Show fewer sections" : "See all sections"}
          <span className="sr-only"> of the crawl map</span>
        </button>
        {!still && (
          <button type="button" className="crawl-demo-toggle" aria-pressed={paused} onClick={() => setPaused(!paused)}>
            {paused ? "Play" : "Pause"}
            <span className="sr-only"> the crawl map animation</span>
          </button>
        )}
      </figcaption>
    </figure>
  );
}

export function ProblemExample() {
  return (
    <article className="evidence-card" aria-labelledby="problem-example-title">
      <p className="evidence-kicker">One of the 7 · tinystudio.in/support</p>
      <h3 id="problem-example-title">The support page doesn’t tell search engines what it is</h3>
      <dl className="evidence-steps">
        <div>
          <dt>What we saw</dt>
          <dd>No structured data on /support, so Google and AI answers can’t tell it is the contact page.</dd>
        </div>
        <div>
          <dt>Suggested fix</dt>
          <dd>
            <pre>
              <code>
                <ins>{'+ <script type="application/ld+json">'}</ins>
                {"\n"}
                <ins>{'+ { "@type": "ContactPage",'}</ins>
                {"\n"}
                <ins>{'+   "url": "/support" }'}</ins>
                {"\n"}
                <ins>{"+ </script>"}</ins>
              </code>
            </pre>
          </dd>
        </div>
        <div>
          <dt>Rerun</dt>
          <dd>
            <strong>Fixed</strong> in the first change, which took the score from 85 to 99.
          </dd>
        </div>
      </dl>
    </article>
  );
}

export function CrawlerExample() {
  return (
    <article className="evidence-card" aria-labelledby="crawler-example-title">
      <p className="evidence-kicker">AI search · example product page</p>
      <h3 id="crawler-example-title">What the AI crawlers can read</h3>
      <p className="evidence-lead">
        GPTBot, ClaudeBot and PerplexityBot read the raw HTML and don’t run JavaScript. Google renders the page.
      </p>
      <table className="evidence-table">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Check</span>
            </th>
            <th scope="col">Raw HTML</th>
            <th scope="col">Real browser</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Main heading</th>
            <td className="is-bad">Missing</td>
            <td>Present</td>
          </tr>
          <tr>
            <th scope="row">Words on the page</th>
            <td className="is-bad">41</td>
            <td>1,284</td>
          </tr>
          <tr>
            <th scope="row">Price in the schema</th>
            <td className="is-bad">Missing</td>
            <td className="is-bad">Missing</td>
          </tr>
          <tr>
            <th scope="row">robots.txt lets them in</th>
            <td>Yes</td>
            <td>Yes</td>
          </tr>
        </tbody>
      </table>
      <p className="evidence-foot">Fix: render the product text on the server, and add the price to the schema.</p>
    </article>
  );
}
