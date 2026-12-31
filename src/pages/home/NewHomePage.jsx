import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef } from "react";
import { SiteFooter, SiteHeader } from "../../components/SiteChrome.jsx";
import { replayHeldTabs } from "../../lib/held-tab.js";
import { usePaywallPlans } from "../../lib/paywall.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchPublicPlans } from "../../lib/requests.js";
import { INVALID_URL_MESSAGE, publicUrlError } from "../../../shared/public-check/url.js";
import { AccessForm, HeroCheckForm, ProofTicker } from "../LandingPage.jsx";
import { CrawlDemo, CrawlerExample, ProblemExample, ReportWindow } from "./home-demos.jsx";
import "../../design/new-look-site.css";
import "./new-home.css";
import { Link } from "../../lib/router.jsx";
import { FIX_PACK_RERUN_SENTENCE } from "../../../shared/offers.js";

const STEPS = [
  { title: "Find", text: "All 412 product pages are red, and the evidence on each points to one template." },
  { title: "Ship", text: "One change to main-product.liquid, as a file you paste or hand to your developer." },
  { title: "Confirm", text: "The rerun loads every page again. The section turns green and the score goes up." }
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

const PROOF_STEPS = [
  ["Before", 85, "7 problems"],
  ["Fix 1", 99, "2 problems"],
  ["Fix 2", 100, "0 problems"]
];

const PULL_REQUEST_LINE = " Or connect GitHub and the fix arrives as a pull request.";

function withPullRequests(step, extras = []) {
  if (step.title !== "Ship" || !extras.some((extra) => extra.key === "githubPullRequests")) return step;
  return { ...step, text: step.text + PULL_REQUEST_LINE };
}

function withLiveExtras(item, extras = []) {
  const tracking = extras.find((extra) => extra.key === "aiVisibility");
  if (item.q !== "Do you check AI search?" || !tracking?.engines) return item;
  return { ...item, a: `${item.a} Pro and Agency Workspace also track whether ${tracking.engines} cite you.` };
}

function planPrice(plan) {
  if (!plan.price) return "";
  if (plan.price === "Free") return "Free";
  const cadence = String(plan.cadence || "").toLowerCase();
  if (cadence.startsWith("one-time")) return `${plan.price} once`;
  if (cadence.startsWith("per month")) return `${plan.price} a month`;
  if (cadence.startsWith("per year")) return `${plan.price} a year`;
  return plan.price;
}

function planNote(plan) {
  const notes = [plan.short];
  if (plan.earlyBird)
    notes.push(`Early-bird price until ${plan.earlyBird.endsLabel}, regular ${plan.earlyBird.regularPrice}.`);
  if (plan.trialDays) notes.push(`${plan.trialDays}-day free trial.`);
  return notes.filter(Boolean).join(" ");
}

const hashAnchor = () =>
  location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1)));

const jumpedTo = (anchor) =>
  Math.abs(anchor.getBoundingClientRect().top - parseFloat(getComputedStyle(anchor).scrollMarginTop || "0")) < 2;

const clearOfHeader = (title, anchor) => {
  const header = document.querySelector(".site-header")?.getBoundingClientRect();
  const top = title?.getBoundingClientRect().top;
  if (header && Number.isFinite(top) && top < header.bottom && (top >= 0 || jumpedTo(anchor)))
    window.scrollBy(0, top - header.bottom - 16);
};

const landOn = (anchor, scroll = true) => {
  const form = anchor.id === "get-started";
  const title = form && document.getElementById("final-title");
  if (scroll) (title || anchor).scrollIntoView();
  else if (title) clearOfHeader(title, anchor);
  const field = form && document.getElementById("email");
  const box = field && field.getBoundingClientRect();
  if (box && box.bottom > 0 && box.top < window.innerHeight) field.focus({ preventScroll: true });
};

export function NewHomePage() {
  const plans = useQuery({ queryKey: queryKeys.publicPlans, queryFn: fetchPublicPlans, staleTime: 300_000 });
  const shownPlans = usePaywallPlans(plans.data?.plans, "pricing");
  const extras = plans.data?.extras;
  useLayoutEffect(() => {
    const anchor = hashAnchor();
    if (anchor) landOn(anchor, window.scrollY === 0);
  }, []);
  useEffect(() => replayHeldTabs(), []);
  useEffect(() => {
    document.title = "SEO Fix Kit: Google and AI search audit that checks its work";
    const root = document.documentElement;
    root.dataset.theme = "light";
    const invalid = (event) => {
      const input = event.target;
      const copy = {
        email: ["Enter your email address to get a sign-in link.", "Enter a full email address, like you@company.com."],
        "hero-url": [publicUrlError(""), publicUrlError(input.value) || INVALID_URL_MESSAGE]
      }[input.id];
      if (!copy) return;
      event.preventDefault();
      const row = input.closest(".landing-form-row");
      const id = `${input.id}-error`;
      let note = document.getElementById(id);
      if (!note) {
        note = document.createElement("p");
        note.className = "field-error";
        note.id = id;
        note.setAttribute("role", "alert");
        row.after(note);
        input.addEventListener(
          "input",
          () => {
            note.remove();
            input.removeAttribute("aria-invalid");
            input.removeAttribute("aria-describedby");
          },
          { once: true }
        );
      }
      note.textContent = copy[input.value ? 1 : 0];
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", id);
      input.focus();
    };
    document.addEventListener("invalid", invalid, true);
    const checkUrl = (event) => {
      const input = event.target.querySelector?.("#hero-url");
      if (!input || !input.value.trim() || !publicUrlError(input.value)) return;
      event.preventDefault();
      invalid({ target: input, preventDefault() {} });
    };
    document.addEventListener("submit", checkUrl, true);
    const land = () => {
      const anchor = hashAnchor();
      if (anchor?.id === "get-started") requestAnimationFrame(() => landOn(anchor));
    };
    window.addEventListener("hashchange", land);
    return () => {
      window.removeEventListener("hashchange", land);
      document.removeEventListener("invalid", invalid, true);
      document.removeEventListener("submit", checkUrl, true);
      delete root.dataset.theme;
    };
  }, []);

  return (
    <div className="nh">
      <SiteHeader
        navEnd={
          <a className="nav-cta" href="/check">
            Check a page
          </a>
        }
        navStart={
          <a className="nav-signup" href="/#get-started">
            Start free
          </a>
        }
        signUp={{ href: "/#get-started", label: "Start free" }}
      />

      <main id="main">
        <section className="home-hero" aria-labelledby="page-title">
          <div className="home-wrap home-hero-grid">
            <div className="home-hero-head">
              <ProofTicker />
              <h1 className="home-title" id="page-title">
                Find what’s costing you Google and AI search traffic. Then ship the fix.
              </h1>
            </div>
            <div className="home-hero-copy">
              <p className="home-lede">
                <span className="home-lede-long">
                  Every page loaded in a real browser and checked for what Google and AI crawlers can read.{" "}
                </span>
                See your score free, then unlock the evidence and code for each fix.
              </p>
              <HeroCheckForm />
            </div>
            <div className="home-hero-map">
              <CrawlDemo />
            </div>
          </div>
          <div className="home-wrap">
            <ol className="home-steps" aria-label="What the crawl map shows">
              {STEPS.map((step) => withPullRequests(step, extras)).map((step, index) => (
                <li key={step.title}>
                  <span className="home-step-n">{index + 1}</span>
                  <h2 className="home-step-title">{step.title}</h2>
                  <p>{step.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="home-band home-report" aria-labelledby="report-title">
          <div className="home-wrap">
            <h2 className="reveal" id="report-title">
              Every problem ranked by what fixing it is worth.
            </h2>
            <p className="home-copy reveal">
              One list for the whole site, biggest gain first. Each row is one pattern across all the pages it affects,
              so the points add up to the score you can reach.
            </p>
            <div className="home-report-shot reveal">
              <ReportWindow />
            </div>
          </div>
        </section>

        <section className="home-section" aria-labelledby="proof-title">
          <div className="home-wrap">
            <div className="home-proof reveal">
              <div className="home-proof-copy">
                <p className="home-label">Proof first, then the fix · case study</p>
                <h2 id="proof-title">
                  85 <span aria-hidden="true">→</span>
                  <span className="sr-only">to</span> 100
                </h2>
                <p>
                  Our founder’s portfolio site had 7 problems. Two small changes fixed all of them, and the same audit
                  ran before and after each one.
                </p>
                <a className="link-arrow" href="/proof">
                  Read the case study <span className="arrow">→</span>
                </a>
              </div>
              <div className="home-proof-card">
                <dl>
                  {PROOF_STEPS.map(([label, score, problems]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>
                        <span className="home-proof-bar" style={{ "--score": score }} aria-hidden="true" />
                        <strong>{score}</strong>
                        <span className="sr-only">/100, </span>
                        <span>{problems}</span>
                      </dd>
                    </div>
                  ))}
                </dl>
                <p>tinystudio.in, 20 June 2026. The same audit ran before and after each change.</p>
              </div>
              <div className="home-evidence">
                <ProblemExample />
                <CrawlerExample />
              </div>
            </div>
          </div>
        </section>

        <section className="home-section" aria-labelledby="pricing-title">
          <div className="home-wrap home-split home-pricing">
            <div className="reveal">
              <h2 id="pricing-title">
                {plans.data?.teaser === false ? "Audits are free. Fix files are paid." : "Free to find. Pay to fix."}
              </h2>
              <p className="home-also">
                Pro and Agency Workspace add weekly reruns and an uptime check every 15 minutes, with an email if a site
                goes down. Every account gets the API and webhooks.
              </p>
              <a className="link-arrow" href="/pricing">
                Compare plans <span className="arrow">→</span>
              </a>
            </div>
            <div className="home-plans reveal">
              {shownPlans.map((plan) => (
                <div className="home-plan" key={plan.key}>
                  <h3>{plan.name}</h3>
                  <p className="home-plan-price">{planPrice(plan)}</p>
                  <p className="home-plan-note">{planNote(plan)}</p>
                </div>
              ))}
              {plans.data?.region?.name && (
                <p className="home-plan-region">
                  Prices adjusted for <span translate="no">{plans.data.region.name}</span>.
                </p>
              )}
            </div>
          </div>
        </section>

        <section className="home-section" aria-labelledby="faq-title">
          <div className="home-wrap home-split">
            <h2 className="reveal" id="faq-title">
              Common questions
            </h2>
            <div className="faq reveal">
              {FAQ.map((item) => withLiveExtras(item, extras)).map((item) => (
                <details key={item.q}>
                  <summary>{item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="home-final" aria-labelledby="final-title">
          <div className="home-wrap reveal">
            <h2 id="final-title">Audit the whole site, free.</h2>
            <p className="home-copy">
              {plans.data?.teaser === false
                ? "Create a free account to audit up to 1,000 pages, keep reports for 30 days and track your score."
                : "Create a free account to audit up to 1,000 pages of a site you verify, see your score and every problem we found, and track it. Unlock a report to see the pages, evidence and fix for each one."}
            </p>
            <AccessForm Sent={AccessSent} focusOnArrival={false} />
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}

function AccessSent({ email, onReset }) {
  const title = useRef(null);
  useEffect(() => title.current?.focus(), []);
  const reset = () => {
    onReset();
    setTimeout(() => document.getElementById("email")?.focus());
  };
  return (
    <div className="landing-form access-sent" id="get-started" role="status">
      <p className="access-sent-title" ref={title} tabIndex={-1}>
        Check your inbox
      </p>
      <p>
        We sent a sign-in link and a code to <strong>{email}</strong>. The link expires in 15 minutes.
      </p>
      <p className="access-sent-actions">
        <Link className="inline-link" to={`/beta?code=1&email=${encodeURIComponent(email)}`}>
          Enter the code instead
        </Link>
        <button className="inline-link" onClick={reset} type="button">
          Use a different email
        </button>
      </p>
    </div>
  );
}
