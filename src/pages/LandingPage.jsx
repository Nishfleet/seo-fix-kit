import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { EarlyBird } from "../components/EarlyBird.jsx";
import { Icon } from "../components/Icon.jsx";
import { ProofField } from "../components/ProofField.jsx";
import { SiteFooter, SiteHeader } from "../components/SiteChrome.jsx";
import { pageStartedAt, readOrCreateFunnelKey, sendAccessBeacon } from "../lib/browser.js";
import { usePaywallPlans } from "../lib/paywall.js";
import { queryKeys } from "../lib/queries.js";
import { fetchPublicPlans, postAccessRequest } from "../lib/public-requests.js";
import { Link } from "../lib/router.jsx";
import "./landing.css";
import { FIX_PACK_RERUN_SENTENCE } from "../../shared/offers.js";
import { settleField } from "../lib/settle-field.js";

const PLATFORMS = ["Shopify", "WordPress", "Webflow", "Squarespace", "Wix", "Framer", "Next.js", "Ghost", "HubSpot"];

function PlatformsMarquee() {
  const [paused, setPaused] = useState(false);
  return (
    <section className="platforms" aria-label="Works with any public site" data-paused={paused || undefined}>
      <p>Works on any public website</p>
      <div className="platforms-track">
        <ul>
          {PLATFORMS.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
        <ul aria-hidden="true">
          {PLATFORMS.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      </div>
      <button type="button" className="platforms-toggle" aria-pressed={paused} onClick={() => setPaused(!paused)}>
        {paused ? "Play" : "Pause"}
        <span className="sr-only"> scrolling list</span>
      </button>
    </section>
  );
}

const STEPS = [
  {
    icon: "search",
    title: "Find",
    text: "Pages load in a real browser, the way Google renders them: every page JavaScript builds and a sample of each template. Problems that disappear once JavaScript runs are dropped."
  },
  {
    icon: "wrench",
    title: "Fix",
    text: "Every problem lists the pages it affects, the evidence, and the code to paste. Send the list to your developer as is."
  },
  {
    icon: "receipt",
    title: "Confirm",
    text: "Ship the fixes, then rerun the audit. Each problem is marked fixed, still open or new."
  }
];

const FEATURES = [
  {
    icon: "sparkle",
    title: "AI search readiness",
    text: "ChatGPT, Claude and Perplexity crawl with bots that read raw HTML and skip JavaScript. See whether your content, schema and headings are there, and whether robots.txt lets them in."
  },
  {
    icon: "queue",
    title: "Repair queue",
    text: "Assign each fix, leave notes, approve changes, and track it until a rerun confirms it."
  },
  {
    icon: "pulse",
    title: "Weekly reruns and downtime alerts",
    text: "With Pro or Agency Workspace, each verified site you audit gets a weekly rerun and an uptime check every 15 minutes, up to your plan’s site limit, with an email if a site goes down."
  },
  {
    icon: "plug",
    title: "API and webhooks",
    text: "Start audits from your own tools, pull results as JSON, and get a webhook when an audit finishes."
  }
];

const FAQ = [
  {
    q: "Do I need an account?",
    a: "Not to check one page. To audit a whole site, sign in with your email and verify you own the site. Then you can audit up to 1,000 pages at a time, keep each report for 30 days and track your score. Unlock a report to see every fix and use the repair queue."
  },
  {
    q: "What does the Fix Pack include?",
    a: `Every fix on a saved report as ready-to-ship files and a guided repair pass. ${FIX_PACK_RERUN_SENTENCE} It is paid once per report, and you only see the offer when a report finds real problems. The pricing page shows today’s price.`
  },
  {
    q: "Do you check AI search?",
    a: "We check what AI crawlers can read: whether your content is in the raw HTML, whether your schema and headings are clear, and whether your pages answer real questions."
  },
  {
    q: "What doesn’t SEO Fix Kit do?",
    a: "It changes your site only when you approve a fix, and every CMS change is previewed first and can be undone. It doesn’t publish content for you or guarantee rankings, traffic, indexing, AI citations or revenue. It shows what is broken and confirms when it is fixed."
  }
];

const PULL_REQUEST_LINE = " Or connect GitHub and we open the fixes as a pull request for you to merge.";

function withPullRequests(step, extras = []) {
  if (step.title !== "Fix" || !extras.some((extra) => extra.key === "githubPullRequests")) return step;
  return { ...step, text: step.text + PULL_REQUEST_LINE };
}

function withLiveExtras(item, extras = []) {
  const tracking = extras.find((extra) => extra.key === "aiVisibility");
  if (item.q !== "Do you check AI search?" || !tracking?.engines) return item;
  return { ...item, a: `${item.a} Pro and Agency Workspace also track whether ${tracking.engines} cite you.` };
}

export function WaitlistPage() {
  const plans = useQuery({ queryKey: queryKeys.publicPlans, queryFn: fetchPublicPlans, staleTime: 300_000 });
  const shownPlans = usePaywallPlans(plans.data?.plans, "pricing");
  useEffect(() => {
    document.title = "SEO Fix Kit: Google and AI search audit that checks its work";
    const root = document.documentElement;
    root.dataset.theme = "light";
    return () => {
      delete root.dataset.theme;
    };
  }, []);

  return (
    <div className="landing">
      <SiteHeader />

      <main id="main" tabIndex={-1}>
        <section className="hero" aria-labelledby="page-title">
          <div className="hero-art">
            <ProofField />
          </div>
          <div className="hero-copy">
            <ProofTicker />
            <h1 className="hero-title enter" id="page-title" style={{ "--enter-delay": "60ms" }}>
              Can Google and AI answers read your site?
            </h1>
            <p className="hero-lede enter" style={{ "--enter-delay": "100ms" }}>
              We load your pages in a real browser, check what Google and the AI crawlers behind ChatGPT, Claude and
              Perplexity can read, prove each problem with evidence, and give you the fix. Then we rerun the audit to
              confirm it worked.
              {plans.data?.extras?.some((extra) => extra.key === "githubPullRequests")
                ? " Connect GitHub and the fixes arrive as a pull request."
                : ""}
            </p>
            <div className="enter" style={{ "--enter-delay": "140ms" }}>
              <HeroCheckForm />
            </div>
          </div>
        </section>

        <PlatformsMarquee />

        <div className="stage" data-theme="dark">
          <ProductShot />
        </div>

        <section className="landing-facts reveal" aria-label="At a glance">
          <div>
            <strong>50,000</strong>
            <span>pages per crawl on Agency, 1,000 on every plan</span>
          </div>
          <div>
            <strong>Chromium</strong>
            <span>renders every page template</span>
          </div>
          <div>
            <strong>Free</strong>
            <span>score and problem count, no card</span>
          </div>
          <div>
            <strong>Rerun</strong>
            <span>marks each problem fixed, open or new</span>
          </div>
        </section>

        <ProductTour />

        <section className="landing-section" aria-labelledby="how-title">
          <header className="landing-section-head reveal">
            <p className="eyebrow">How it works</p>
            <h2 id="how-title">Every audit ends with a rerun.</h2>
          </header>
          <ol className="landing-steps">
            {STEPS.map((step) => withPullRequests(step, plans.data?.extras)).map((step, index) => (
              <li className="card reveal" key={step.title}>
                <span className="landing-step-icon">
                  <Icon name={step.icon} />
                </span>
                <span className="landing-step-number">0{index + 1}</span>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="landing-section" aria-labelledby="features-title">
          <header className="landing-section-head reveal">
            <p className="eyebrow">Features</p>
            <h2 id="features-title">Each problem comes with what you need to fix it.</h2>
          </header>
          <div className="landing-bento">
            {FEATURES.map((feature) => (
              <article className="card reveal" key={feature.title}>
                <span className="landing-feature-icon">
                  <Icon name={feature.icon} />
                </span>
                <h3>{feature.title}</h3>
                <p>{feature.text}</p>
              </article>
            ))}
            <article className="card landing-bento-wide reveal">
              <div className="landing-bento-copy">
                <span className="landing-feature-icon">
                  <Icon name="shieldCheck" />
                </span>
                <h3>False alarms filtered out</h3>
                <p>
                  Scanners that only read raw HTML flag headings and text that JavaScript adds later. We check the
                  rendered page too and drop those flags.
                </p>
              </div>
              <FalseAlarmDiff />
            </article>
            <article className="card landing-bento-wide reveal">
              <div className="landing-bento-copy">
                <span className="landing-feature-icon">
                  <Icon name="code" />
                </span>
                <h3>Code you can paste</h3>
                <p>
                  Missing meta tags, schema and social previews come with the exact snippet, filled in from your page.
                </p>
              </div>
              <pre className="landing-snippet" aria-label="Example fix" data-theme="dark">
                <code>
                  <span className="tok-tag">&lt;meta</span> <span className="tok-attr">property</span>=
                  <span className="tok-str">&quot;og:image&quot;</span>
                  {"\n  "}
                  <span className="tok-attr">content</span>=
                  <span className="tok-str">&quot;https://example.com/og.png&quot;</span>{" "}
                  <span className="tok-tag">/&gt;</span>
                </code>
              </pre>
            </article>
          </div>
        </section>

        <section className="landing-proof reveal" aria-labelledby="proof-title">
          <div className="landing-proof-copy">
            <p className="eyebrow">Case study</p>
            <h2 id="proof-title">85 to 100 in two fixes.</h2>
            <p>
              Our founder’s portfolio site had 7 problems. Two small changes fixed all of them, and the same audit ran
              before and after each one.
            </p>
            <a className="link-arrow" href="/proof">
              Read the case study <span className="arrow">→</span>
            </a>
          </div>
          <dl className="landing-proof-scores">
            {[
              ["Before", 85, "7 problems"],
              ["After fix 1", 99, "2 problems"],
              ["After fix 2", 100, "0 problems"]
            ].map(([label, score, problems]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {score}
                  <span className="sr-only">/100, </span>
                  <span className="landing-proof-bar" style={{ "--score": score }} aria-hidden="true" />
                  <span>{problems}</span>
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="landing-section" aria-labelledby="pricing-title">
          <header className="landing-section-head reveal">
            <p className="eyebrow">Pricing</p>
            <h2 id="pricing-title">
              {plans.data?.teaser === false
                ? "Audits are free. Pay only for fixes."
                : "See what’s wrong for free. Pay to see how to fix it."}
            </h2>
          </header>
          <div className="landing-plans">
            {shownPlans.map((plan) => (
              <article className={`card reveal${plan.featured ? " featured" : ""}`} key={plan.key}>
                <h3>{plan.name}</h3>
                {plan.price && <p className="landing-price">{plan.price}</p>}
                <p className="landing-cadence">{plan.cadence}</p>
                <EarlyBird offer={plan.earlyBird} />
                <p>{plan.short}</p>
              </article>
            ))}
          </div>
          {plans.data?.region?.name && (
            <p className="landing-cadence">
              Prices adjusted for <span translate="no">{plans.data.region.name}</span>.
            </p>
          )}
          <a className="link-arrow landing-more" href="/pricing">
            Compare plans <span className="arrow">→</span>
          </a>
        </section>

        <section className="landing-section landing-faq-section" aria-labelledby="faq-title">
          <header className="landing-section-head reveal">
            <p className="eyebrow">Questions</p>
            <h2 id="faq-title">Common questions</h2>
          </header>
          <div className="faq reveal">
            {FAQ.map((item) => withLiveExtras(item, plans.data?.extras)).map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="landing-final hero-light reveal" aria-labelledby="final-title">
          <h2 className="ink-gradient" id="final-title">
            Audit the whole site, free.
          </h2>
          <p>
            {plans.data?.teaser === false
              ? "Create a free account to audit up to 1,000 pages, keep reports for 30 days and track your score."
              : "Create a free account to audit up to 1,000 pages of a site you verify, see your score and every problem we found, and track it. Unlock a report to see the pages, evidence and fix for each one."}
          </p>
          <div className="landing-final-form">
            <AccessForm />
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}

const TOUR = [
  {
    key: "report",
    label: "Report",
    title: "Every problem, ranked, with evidence.",
    text: "Problems in fix-first order, with severity, evidence from the rendered page and the snippet to paste.",
    src: "/tour/report.webp",
    alt: "SEO Fix Kit report: a score, problem counts, and a fix-first list"
  },
  {
    key: "pages",
    label: "Pages",
    title: "Each page checked, each template in a real browser.",
    text: "Score, headings, word count, links and load time for each page the audit opened.",
    src: "/tour/pages.webp",
    alt: "SEO Fix Kit pages table: a score and checks for each page of the site"
  }
];

function ProductTour() {
  const [active, setActive] = useState(TOUR[0].key);
  const current = TOUR.find((item) => item.key === active);

  return (
    <section className="landing-section tour" aria-labelledby="tour-title">
      <header className="landing-section-head reveal">
        <p className="eyebrow">Product</p>
        <h2 id="tour-title">Screens from the real app.</h2>
      </header>
      <div className="tour-tabs" role="tablist" aria-label="Product screens">
        {TOUR.map((item) => (
          <button
            aria-controls="tour-panel"
            aria-selected={item.key === active}
            className="tour-tab"
            id={`tour-tab-${item.key}`}
            key={item.key}
            onClick={() => setActive(item.key)}
            role="tab"
            type="button"
          >
            <strong>{item.label}</strong>
            <span>{item.title}</span>
          </button>
        ))}
      </div>
      <div aria-labelledby={`tour-tab-${current.key}`} className="tour-panel" id="tour-panel" role="tabpanel">
        <p>{current.text}</p>
        <div className="tour-frame">
          {TOUR.map((item) => (
            <img
              alt={item.alt}
              decoding="async"
              height="1012"
              hidden={item.key !== active}
              key={item.key}
              loading="lazy"
              src={item.src}
              width="1600"
            />
          ))}
        </div>
      </div>
    </section>
  );
}

export function ProofTicker() {
  return (
    <a className="hero-ticker enter" href="/proof">
      <span className="hero-ticker-label">Case study</span>
      <span className="sr-only">Score went from 85 to 100.</span>
      <span aria-hidden="true" className="hero-ticker-value">
        85 → <strong>100</strong>
      </span>
      <span className="hero-ticker-note">7 problems fixed, confirmed by rerun</span>
      <span aria-hidden="true" className="arrow">
        →
      </span>
    </a>
  );
}

export const HeroCheckForm = () => (
  <form
    className="landing-form"
    action="/check"
    method="get"
    role="search"
    aria-label="Check a page"
    toolname="check_page"
    tooldescription="Run a free SEO Fix Kit check on one public page. Use it when someone wants to know how a page scores for Google and AI answers. Returns the score and where the problems are. Example: yoursite.com"
  >
    <label className="sr-only" htmlFor="hero-url">
      Page to check
    </label>
    <div className="landing-form-row">
      <input
        autoCapitalize="off"
        autoComplete="url"
        id="hero-url"
        inputMode="url"
        name="url"
        placeholder="yoursite.com"
        toolparamdescription="The page to check, like yoursite.com or https://yoursite.com/pricing"
        required
        spellCheck="false"
        type="text"
      />
      <button className="btn btn-primary" type="submit">
        Check it free
      </button>
    </div>
    <p className="form-message">
      Free for any public page. No account, no card. You see your score and where the problems are.
    </p>
    <p className="landing-form-alt">
      Or <a href="#get-started">create a free account to audit the whole site →</a>
    </p>
  </form>
);

export function AccessForm({ Sent = null, errorByField = false, focusOnArrival = true } = {}) {
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [status, setStatus] = useState("idle");
  const [message, setMessage] = useState("");
  const [codeEmail, setCodeEmail] = useState("");
  const [formStartedAt] = useState(pageStartedAt);
  const [funnelKey] = useState(() => readOrCreateFunnelKey());
  const [inputFired, setInputFired] = useState(false);
  const [refused, setRefused] = useState(false);
  const field = useRef(null);

  useEffect(() => {
    if (!focusOnArrival) return undefined;
    const arrive = () => {
      if (location.hash !== "#get-started") return;
      requestAnimationFrame(() => document.getElementById("email")?.focus());
    };
    arrive();
    window.addEventListener("hashchange", arrive);
    return () => window.removeEventListener("hashchange", arrive);
  }, [focusOnArrival]);

  useEffect(() => {
    sendAccessBeacon("beta_view", {
      funnelKey,
      source: "homepage-access",
      landingPath: window.location.pathname + window.location.search || "/",
      timeOnPageMs: 0
    });
  }, [funnelKey]);

  useEffect(() => {
    if (refused) field.current?.focus();
  }, [refused]);

  function handleEmailChange(event) {
    setEmail(event.target.value);
    setRefused(false);
    if (!inputFired && event.target.value) {
      setInputFired(true);
      sendAccessBeacon("beta_input", {
        funnelKey,
        source: "homepage-access",
        landingPath: window.location.pathname + window.location.search || "/",
        timeOnPageMs: Date.now() - formStartedAt
      });
    }
  }

  function requestAccess(event) {
    event.preventDefault();
    if (status === "submitting") return;
    const typed = String(new FormData(event.currentTarget).get("email") || email);
    const done = sendAccess(typed);
    const native = event.nativeEvent;
    if (native?.agentInvoked && typeof native.respondWith === "function") native.respondWith(done);
  }

  async function sendAccess(address) {
    setStatus("submitting");
    setMessage("");
    setRefused(false);

    try {
      const payload = await postAccessRequest({
        email: address,
        company,
        source: "homepage-access",
        formStartedAt,
        funnelKey
      });
      const sent =
        payload.status === "sent"
          ? `Check your inbox. We sent a sign-in link and a code to ${address.trim()}. The link expires in 15 minutes.`
          : payload.message || "Check your inbox for a sign-in link.";
      setStatus("success");
      setMessage(sent);
      setCodeEmail(address.trim());
      settleField(setEmail, address, "");
      settleField(setCompany, company, "");
      return sent;
    } catch (error) {
      const failed = error.message || "We couldn’t send the link. Check the address and try again.";
      setRefused(error.status === 400);
      setStatus("error");
      setMessage(failed);
      return failed;
    }
  }

  const refusedByField = errorByField && status === "error";

  if (Sent && status === "success" && codeEmail) return <Sent email={codeEmail} onReset={() => setStatus("idle")} />;

  return (
    <form
      className="landing-form"
      id="get-started"
      onSubmit={requestAccess}
      toolname="start_free_account"
      tooldescription="Create a free SEO Fix Kit account by email. Use it when someone wants to audit a whole site. Returns a message saying a sign-in link was emailed. Example: you@company.com"
    >
      <label className="sr-only" htmlFor="email">
        Email
      </label>
      <div className="landing-form-row">
        <input
          aria-describedby={refused ? "access-message" : undefined}
          aria-invalid={refused || undefined}
          autoComplete="email"
          id="email"
          inputMode="email"
          name="email"
          onChange={handleEmailChange}
          placeholder="you@company.com"
          ref={field}
          required
          toolparamdescription="The email address that gets the sign-in link"
          type="email"
          value={email}
        />
        {refusedByField && (
          <p className="field-error" id="access-message" role="alert">
            {message}
          </p>
        )}
        <button aria-disabled={status === "submitting" || undefined} className="btn btn-primary" type="submit">
          {status === "submitting" ? "Sending…" : "Start free"}
        </button>
      </div>
      <label aria-hidden="true" className="honeypot" htmlFor="company">
        Company
        <input
          autoComplete="off"
          id="company"
          onChange={(event) => setCompany(event.target.value)}
          tabIndex={-1}
          type="text"
          value={company}
        />
      </label>
      <p
        className={`form-message ${refusedByField ? "" : status}`}
        aria-live="polite"
        id={refusedByField ? undefined : "access-message"}
      >
        {(!refusedByField && message) || "We’ll email you a sign-in link. No password, no card."}
        {status === "success" && codeEmail && (
          <>
            {" "}
            <Link className="inline-link" to={`/beta?code=1&email=${encodeURIComponent(codeEmail)}`}>
              Enter the code instead
            </Link>
          </>
        )}
      </p>
    </form>
  );
}

const SHOT_ROWS = [
  {
    severity: "critical",
    label: "Critical",
    text: "Pricing page is set to noindex",
    pages: "1 page",
    status: "Fix ready"
  },
  {
    severity: "warning",
    label: "Warning",
    text: "12 pages share the same title",
    pages: "12 pages",
    status: "Fix ready"
  },
  {
    severity: "notice",
    label: "Notice",
    text: "Social preview image missing",
    pages: "48 pages",
    status: "Proven fixed"
  },
  {
    severity: "ok",
    label: "Filtered",
    text: "“Missing H1” filtered: the H1 renders after load",
    pages: "6 pages",
    status: "Ignored"
  }
];

const ProductShot = () => (
  <figure className="shot enter" aria-label="Example SEO Fix Kit report" style={{ "--enter-delay": "220ms" }}>
    <div className="shot-bar">
      <span className="shot-dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="shot-url">example.com · 48 pages audited</span>
      <span className="shot-tabs" aria-hidden="true">
        <span className="is-active">Repair queue</span>
        <span>Pages</span>
        <span>Proof</span>
      </span>
    </div>
    <div className="shot-body">
      <aside className="shot-side">
        <ShotRing before={72} after={96} />
        <dl className="shot-counts">
          <div>
            <dt>Critical</dt>
            <dd className="sev-critical">1</dd>
          </div>
          <div>
            <dt>Warnings</dt>
            <dd className="sev-warning">3</dd>
          </div>
          <div>
            <dt>False alarms filtered</dt>
            <dd className="sev-ok">6</dd>
          </div>
        </dl>
      </aside>
      <div className="shot-main">
        <p className="shot-heading">Repair queue</p>
        <ul className="shot-rows">
          {SHOT_ROWS.map((row, index) => (
            <li
              className={`enter${row.severity === "ok" ? " is-filtered" : ""}`}
              key={row.text}
              style={{ "--enter-delay": `${420 + index * 70}ms` }}
            >
              <span className={`chip chip-${row.severity}`}>{row.label}</span>
              <span className="shot-row-text">{row.text}</span>
              <span className="shot-row-pages">{row.pages}</span>
              <span className={`shot-status${row.status === "Proven fixed" ? " is-proven" : ""}`}>{row.status}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="shot-detail">
        <p className="shot-heading">Suggested fix</p>
        <pre className="landing-snippet">
          <code>
            <span className="tok-tag">&lt;meta</span> <span className="tok-attr">property</span>=
            <span className="tok-str">&quot;og:image&quot;</span>
            {"\n  "}
            <span className="tok-attr">content</span>=<span className="tok-str">&quot;/og.png&quot;</span>{" "}
            <span className="tok-tag">/&gt;</span>
          </code>
        </pre>
        <div className="shot-receipt">
          <p className="shot-heading">Rerun proof</p>
          <p>
            <strong>3 fixed</strong> · 0 new · 1 still open
          </p>
        </div>
      </div>
    </div>
    <figcaption>Example report</figcaption>
  </figure>
);

function ShotRing({ before, after }) {
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="shot-ring">
      <svg aria-hidden="true" viewBox="0 0 80 80">
        <circle className="shot-ring-track" cx="40" cy="40" r={radius} />
        <circle
          className="shot-ring-before"
          cx="40"
          cy="40"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - before / 100)}
        />
        <circle
          className="shot-ring-after"
          cx="40"
          cy="40"
          r={radius}
          strokeDasharray={circumference}
          style={{ "--ring-from": circumference * (1 - before / 100), "--ring-to": circumference * (1 - after / 100) }}
        />
      </svg>
      <div className="shot-ring-label">
        <strong>{after}</strong>
        <span>from {before}</span>
      </div>
    </div>
  );
}

const FalseAlarmDiff = () => (
  <div className="landing-diff" aria-label="Raw HTML compared with the rendered page" data-theme="dark">
    <div>
      <p className="landing-diff-head">Raw HTML</p>
      <p className="landing-diff-row is-bad">
        <Icon name="x" size={14} /> No &lt;h1&gt; found
      </p>
      <p className="landing-diff-row is-bad">
        <Icon name="x" size={14} /> 41 words
      </p>
    </div>
    <div>
      <p className="landing-diff-head">Real browser</p>
      <p className="landing-diff-row is-good">
        <Icon name="check" size={14} /> &lt;h1&gt; present
      </p>
      <p className="landing-diff-row is-good">
        <Icon name="check" size={14} /> 1,284 words
      </p>
    </div>
  </div>
);
