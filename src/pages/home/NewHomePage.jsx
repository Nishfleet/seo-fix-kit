import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { SiteFooter, SiteHeader } from "../../components/SiteChrome.jsx";
import { usePaywallPlans } from "../../lib/paywall.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchPublicPlans } from "../../lib/requests.js";
import { AccessForm, HeroCheckForm, ProofTicker } from "../LandingPage.jsx";
import { CrawlDemo, ReportWindow } from "./home-demos.jsx";
import "./new-home.css";

const STEPS = [
  {
    title: "Find",
    text: "Every one of the 412 product pages is red. The evidence on each points to the same template."
  },
  {
    title: "Ship",
    text: "One change to main-product.liquid. The fix comes as a file you can paste or hand to your developer."
  },
  {
    title: "Confirm",
    text: "The rerun loads every page again. The section turns green and the score goes up."
  }
];

const FEATURES = [
  {
    title: "AI search readiness",
    text: "ChatGPT, Claude and Perplexity crawl with bots that read raw HTML and skip JavaScript. See whether your content, schema and headings are there, and whether robots.txt lets them in."
  },
  {
    title: "False alarms filtered out",
    text: "Scanners that only read raw HTML flag headings and text that JavaScript adds later. We check the rendered page too and drop those flags."
  },
  {
    title: "Weekly reruns and downtime alerts",
    text: "With Pro or Agency Workspace, each verified site gets a weekly rerun and an uptime check every 15 minutes, with an email if it goes down."
  },
  {
    title: "API and webhooks",
    text: "Start audits from your own tools, pull results as JSON, and get a webhook when an audit finishes."
  }
];

const FAQ = [
  {
    q: "Do I need an account?",
    a: "Not to check one page. To audit a whole site, sign in with your email and verify you own the site. Then you can audit up to 1,000 pages at a time, keep every report and track your score. Unlock a report to see every fix and use the repair queue."
  },
  {
    q: "What does the Fix Pack include?",
    a: "Every fix on a saved report as ready-to-ship files, a guided repair pass, and a rerun after your fixes ship to confirm them. It is paid once per report, and you only see the offer when a report finds real problems. The pricing page shows today’s price."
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

export function NewHomePage() {
  const plans = useQuery({ queryKey: queryKeys.publicPlans, queryFn: fetchPublicPlans, staleTime: 300_000 });
  const shownPlans = usePaywallPlans(plans.data?.plans, "pricing");
  const extras = plans.data?.extras;
  useEffect(() => {
    document.title = "SEO Fix Kit: Google and AI search audit that checks its work";
    const root = document.documentElement;
    root.dataset.theme = "light";
    return () => {
      delete root.dataset.theme;
    };
  }, []);

  return (
    <div className="nh">
      <SiteHeader />

      <main id="main">
        <section className="home-hero" aria-labelledby="page-title">
          <div className="home-wrap">
            <ProofTicker />
            <h1 className="home-title enter" id="page-title" style={{ "--enter-delay": "40ms" }}>
              Find what’s costing you Google and AI search traffic. Then ship the fix.
            </h1>
            <p className="home-lede enter" style={{ "--enter-delay": "90ms" }}>
              SEO Fix Kit loads every page in a real browser, checks what Google and the AI crawlers behind ChatGPT,
              Claude and Perplexity can read, shows the evidence for each problem and gives you the code that fixes it.
              A rerun then checks every page again.
            </p>
            <div className="enter" style={{ "--enter-delay": "140ms" }}>
              <HeroCheckForm />
            </div>
          </div>
          <div className="home-hero-stage">
            <div className="home-wrap enter" style={{ "--enter-delay": "220ms" }}>
              <ReportWindow />
            </div>
          </div>
        </section>

        <section className="home-band home-map" aria-labelledby="map-title">
          <div className="home-wrap home-split">
            <div className="home-split-copy reveal">
              <h2 id="map-title">One square for every page. One change fixes 412.</h2>
              <p className="home-copy">
                Pages are grouped the way your site is built, so a problem shows up where it starts. When a whole
                section is red, it is usually one template, and one fix.
              </p>
              <ol className="home-steps">
                {STEPS.map((step) => withPullRequests(step, extras)).map((step) => (
                  <li key={step.title}>
                    <h3>{step.title}</h3>
                    <p>{step.text}</p>
                  </li>
                ))}
              </ol>
            </div>
            <CrawlDemo />
          </div>
        </section>

        <section className="home-section" aria-labelledby="features-title">
          <div className="home-wrap">
            <h2 className="reveal" id="features-title">
              Proof first, then the fix.
            </h2>
            <p className="home-copy reveal">
              Each problem lists the pages it affects, the evidence from the rendered page and the code to paste. Send
              the list to your developer as it is.
            </p>
            <ul className="home-features">
              {FEATURES.map((feature) => (
                <li className="reveal" key={feature.title}>
                  <h3>{feature.title}</h3>
                  <p>{feature.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="home-section" aria-labelledby="proof-title">
          <div className="home-wrap">
            <div className="home-proof reveal">
              <div className="home-proof-copy">
                <p className="home-label">Case study</p>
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
                <p>tinystudio.in, 20 Jun 2026. The same audit ran before and after each change.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="home-section" aria-labelledby="pricing-title">
          <div className="home-wrap home-split home-pricing">
            <div className="reveal">
              <h2 id="pricing-title">
                {plans.data?.teaser === false ? "Audits are free. Pay only for fixes." : "Free to find. Pay to fix."}
              </h2>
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
              Create a free account to audit up to 1,000 pages, keep every report and track your score.
            </p>
            <AccessForm />
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
