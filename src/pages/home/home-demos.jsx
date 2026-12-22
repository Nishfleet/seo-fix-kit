import { useEffect, useLayoutEffect, useRef, useState } from "react";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export const EXAMPLE_HOST = "fernwaysupply.example";

const TOP_FIXES = [
  { title: "Product schema is missing the price", line: "Critical · Structured data · 412 pages", gain: 5 },
  { title: "Collection pages have no meta description", line: "Critical · Content · 64 pages", gain: 4 },
  { title: "Help articles load a 900 KB header image", line: "Warning · Speed · 118 pages", gain: 2 }
];

const LATER_FIXES = [
  { title: "Blog titles run past 60 characters", line: "Warning · Content · 90 pages", gain: 1, sev: "warning" },
  { title: "Guides link to pages that moved", line: "Notice · Links · 40 pages", gain: 1, sev: "notice" }
];

export function ReportWindow() {
  return (
    <figure className="report-window" aria-labelledby="report-window-caption">
      <div className="report-window-frame" aria-hidden="true">
        <div className="rw-side">
          <span className="rw-brand">SEO Fix Kit</span>
          <span>Home</span>
          <span className="is-active">Reports</span>
          <span>Sites</span>
          <span>AI visibility</span>
          <span>Clients</span>
        </div>
        <div className="rw-main">
          <p className="rw-crumbs">Reports / {EXAMPLE_HOST}</p>
          <div className="rw-head">
            <div>
              <p className="rw-host">{EXAMPLE_HOST}</p>
              <p className="rw-meta">Audited Mon 7 Dec · 1,248 pages loaded in a real browser</p>
            </div>
            <span className="rw-button">Download fix files</span>
          </div>
          <div className="rw-score">
            <p className="rw-score-value">
              71<span>/100</span>
            </p>
            <p>
              <strong>34 problems</strong> on 875 pages: 6 critical, 13 warnings and 15 notices. Fix the first three
              below and your score could go from 71 to <strong>82</strong>.
            </p>
          </div>
          <p className="rw-tabs">
            <span className="is-active">
              To fix <em>34</em>
            </span>
            <span>Fixed</span>
            <span>
              Pages <em>1,248</em>
            </span>
            <span>History</span>
          </p>
          <p className="rw-group">Fix these first</p>
          <ol className="rw-rows">
            {TOP_FIXES.map((row, index) => (
              <li className="enter" key={row.title} style={{ "--enter-delay": `${360 + index * 70}ms` }}>
                <span className="rw-num">{index + 1}</span>
                <span className="rw-row-text">
                  <strong>{row.title}</strong>
                  <span>{row.line}</span>
                </span>
                <span className="rw-gain">+{row.gain}</span>
              </li>
            ))}
          </ol>
          <p className="rw-group">Then</p>
          <ul className="rw-rows rw-rows-later">
            {LATER_FIXES.map((row) => (
              <li key={row.title}>
                <span className={`rw-dot rw-dot-${row.sev}`} />
                <span className="rw-row-text">
                  <strong>{row.title}</strong>
                  <span>{row.line}</span>
                </span>
                <span className="rw-gain">+{row.gain}</span>
              </li>
            ))}
          </ul>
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
const PITCH = 10;
const SQUARE = 8;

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
  const [stage, setStage] = useState("done");
  const [paused, setPaused] = useState(false);
  const [still, setStill] = useState(false);

  const paint = (amount) => {
    progress.current = amount;
    if (!colours.current) return;
    SQUARES.forEach((squares, index) => {
      const canvas = canvases.current[index];
      if (!canvas) return;
      drawSection(canvas, squares, colours.current, index === FIXED_SECTION ? Math.round(amount * squares.length) : 0);
    });
    if (scoreRef.current) scoreRef.current.textContent = String(lerp(SCORE_BEFORE, SCORE_AFTER, amount));
    for (const item of LEGEND) {
      const node = countRefs.current[item.key];
      if (node) node.textContent = lerp(item.before, item.after, amount).toLocaleString("en-US");
    }
  };

  useIsoLayoutEffect(() => {
    const node = root.current;
    colours.current = readColours(node);
    paint(1);
    const observer = new ResizeObserver(() => paint(progress.current));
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
      frame = requestAnimationFrame(tick);
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting === visible) return;
        visible = entry.isIntersecting;
        cancelAnimationFrame(frame);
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
      cancelAnimationFrame(frame);
    };
  }, [still, paused]);

  const shown = still || paused ? "done" : stage;

  return (
    <figure className="crawl-demo" ref={root} data-stage={shown} aria-labelledby="crawl-demo-summary">
      <p className="sr-only" id="crawl-demo-summary">
        Crawl map of an example shop, {EXAMPLE_HOST}: 1,248 pages in seven sections. All 412 product pages had the same
        critical problem. One change to the product template fixed it, and the rerun found all 412 fixed. The score went
        from 71 to 76.
      </p>
      <div className="crawl-demo-card" aria-hidden="true">
        <div className="crawl-demo-head">
          <div>
            <p className="crawl-demo-host">{EXAMPLE_HOST}</p>
            <p className="crawl-demo-meta">1,248 pages · example site</p>
          </div>
          <p className="crawl-demo-score">
            <span className="crawl-demo-delta">+5</span>
            <strong ref={scoreRef}>{SCORE_AFTER}</strong>
          </p>
        </div>
        <div className="crawl-demo-map">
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
                style={{ height: `${Math.ceil(section.pages / 72) * PITCH - 2}px` }}
              />
            </div>
          ))}
        </div>
        <ul className="crawl-demo-legend">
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
          <p className="crawl-demo-fix-title">
            Add the price to the product schema
            <span className="crawl-demo-badge">{shown === "open" ? "Fix ready" : "Shipped"}</span>
          </p>
          <pre>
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
        <p className="crawl-demo-rerun">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="m3.5 8.5 3 3 6-7" />
          </svg>
          <span>
            <strong>Rerun, Mon 14 Dec:</strong> 412 of 412 product pages fixed. Score +5.
          </span>
        </p>
      </div>
      <figcaption>
        {still ? "The finished state is shown because reduced motion is on." : "Plays on a loop while it is on screen."}{" "}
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
