import { COMPARISONS } from "../../shared/acquisition-pages.js";
import { MOVED_PATHS } from "../../shared/growth-paths.js";
import { dodoCountryFromRequest, dodoFixPackProductId } from "../../shared/dodo.js";
import { refreshEngineHealth } from "../lib/ai-answer-engines.js";
import { OFFER_KEYS } from "../../shared/offers.js";
import { LOCALES, LOCALIZED_PATHS, localizedPath } from "../../shared/localized-pages.js";
import { FREE_TOOLS } from "../../shared/free-tools/catalog.js";
import { secureHeaders } from "../lib/http.js";
import { teaserReportsOn } from "../lib/plan-access.js";
import { advertisedEarlyBird, listedPlanPrice, loadPublicPlans } from "../lib/plan-pricing.js";
import { mailProvidersOn } from "../lib/outreach-mail.js";
import { FEATURE_PAGES } from "../routes/pages/features.js";
import { approvedQuotes } from "../lib/customer-quotes.js";
import { ownSiteSpeed } from "../lib/performance.js";
import { ownScoreHistory } from "../lib/own-score-history.js";
import { lazy, LLMS_LINK, originOf, textResponse } from "../lib/route-kit.js";
import { isLocalizedPageReady, localizedPageResponse, withPageHreflang } from "../routes/localized-pages.js";
import * as pages from "../routes/pages.js";
import * as status from "../routes/status.js";
import * as growth from "../routes/growth-pages.js";
import { checkHtml } from "../routes/public-check.js";
import { toolPageHtml, toolsIndexHtml } from "../routes/tools.js";
import { checksIndexHtml, checksJson, checksMarkdown } from "../routes/checks.js";
import { issueHtml, issueMarkdownText, issuesIndexHtml } from "../routes/issues.js";
import {
  helpArticleHtml,
  helpArticleLookFinal,
  helpIndexHtml,
  helpInstallLinks,
  helpMarkdown,
  helpSearchIndex
} from "../routes/help.js";
import {
  accessibilityHtml,
  agenciesHtml,
  listedPriceLabel,
  pressHtml,
  securityHtml,
  securityQuestionnaireCsv
} from "../routes/company-pages.js";
import { aiPromptsHtml } from "../routes/ai-prompts-page.js";
import { crossSiteRefusal } from "../lib/same-site-forms.js";
import { withServerLook } from "../lib/new-look.js";
import { withPageShape } from "../lib/new-look-shape.js";
import { withLiveCmsClaims } from "../lib/integration-ready.js";
import { withLiveReportDomainClaims } from "../lib/report-domain-claims.js";
import { agentSkillsHtml } from "../routes/agent-skills-page.js";
import { seoMythsHtml } from "../routes/seo-myths-page.js";
import { agencyToolsHtml } from "../routes/agency-tools-page.js";
import { AGENCY_TOOLS_PATH } from "../../shared/agency-tools.js";
import { linkGraphReady } from "../lib/link-graph.js";
import { AGENCY_BOOKING_PATH, agencyBookingTarget, agencyBookingUrl } from "../../shared/agency-booking.js";

const platformPages = () => import("../routes/platform-pages.js");
const freeFixRequest = lazy(() => import("../routes/free-fix-requests.js"), "freeFixRequest");
const apiReferenceRoutes = () => import("../routes/api-reference.js");
const pricingWithExperiments = lazy(() => import("../routes/paywall.js"), "pricingWithExperiments");
export function register(app) {
  const previewFinalRoute = (path, render, headers) =>
    app.get(path, async (c) => {
      const look = { newLook: c.get("look") === "new" };
      await refreshEngineHealth(c.env);
      const html = await render(c, look);
      if (!html) return c.notFound();
      if (look.newLook) c.set("lookFinal", true);
      return textResponse(html, "text/html; charset=utf-8", headers);
    });
  previewFinalRoute("/privacy", (c, look) => pages.privacyHtml(originOf(c), look));
  previewFinalRoute("/support", (c, look) => pages.supportHtml(originOf(c), c.env, look));
  previewFinalRoute("/terms", (c, look) => pages.termsHtml(originOf(c), c.env, look));
  previewFinalRoute("/dpa", (c, look) => pages.dpaHtml(originOf(c), look));
  for (const path of ["/.well-known/security.txt", "/security.txt"]) {
    app.get(path, (c) => textResponse(pages.securityTxt(originOf(c)), "text/plain; charset=utf-8"));
  }
  previewFinalRoute("/docs/api", async (c, look) => (await apiReferenceRoutes()).apiReferenceHtml(originOf(c), look));
  app.get("/openapi.json", async (c) =>
    textResponse(
      JSON.stringify((await apiReferenceRoutes()).openApiDocument(originOf(c)), null, 2),
      "application/json; charset=utf-8",
      {
        "access-control-allow-origin": "*",
        "cache-control": "public, max-age=3600"
      }
    )
  );
  app.get("/help-index.json", (c) =>
    textResponse(
      JSON.stringify(helpSearchIndex(helpInstallLinks(c.env), { withBody: c.req.query("body") === "1" })),
      "application/json; charset=utf-8",
      { "cache-control": "public, max-age=3600" }
    )
  );
  previewFinalRoute("/docs", (c, look) => helpIndexHtml(originOf(c), c.req.query("q"), helpInstallLinks(c.env), look));
  app.get("/docs/:slug", (c) => {
    const slug = c.req.param("slug");
    if (slug.endsWith(".md")) {
      const markdown = helpMarkdown(originOf(c), slug.slice(0, -3), helpInstallLinks(c.env));
      return markdown ? textResponse(markdown, "text/markdown; charset=utf-8") : c.notFound();
    }
    const newLook = c.get("look") === "new";
    const html = helpArticleHtml(originOf(c), slug, helpInstallLinks(c.env), { newLook });
    if (html && newLook) c.set("lookFinal", helpArticleLookFinal(slug));
    return html
      ? textResponse(html, "text/html; charset=utf-8", {
          link: `${LLMS_LINK}, </docs/${slug}.md>; rel="alternate"; type="text/markdown"`
        })
      : c.notFound();
  });
  previewFinalRoute("/changelog", (c, look) => pages.changelogHtml(originOf(c), look));
  previewFinalRoute("/issues", (c, look) => issuesIndexHtml(originOf(c), look));
  previewFinalRoute("/checks", (c, look) => checksIndexHtml(originOf(c), look));
  previewFinalRoute("/seo-myths", (c, look) => seoMythsHtml(originOf(c), look));
  app.get("/checks.md", (c) => textResponse(checksMarkdown(originOf(c)), "text/markdown; charset=utf-8"));
  app.get("/checks.json", () => textResponse(JSON.stringify(checksJson()), "application/json; charset=utf-8"));
  app.get("/issues/:slug", (c) => {
    const slug = c.req.param("slug");
    if (slug.endsWith(".md")) {
      const markdown = issueMarkdownText(originOf(c), slug.slice(0, -3));
      return markdown ? textResponse(markdown, "text/markdown; charset=utf-8") : c.notFound();
    }
    const newLook = c.get("look") === "new";
    const html = issueHtml(originOf(c), slug, { newLook });
    if (html && newLook) c.set("lookFinal", true);
    return html ? textResponse(html, "text/html; charset=utf-8") : c.notFound();
  });
  previewFinalRoute("/blog", (c, look) => pages.blogIndexHtml(originOf(c), look));
  app.get("/blog/feed.xml", (c) => textResponse(pages.blogFeed(originOf(c)), "application/rss+xml; charset=utf-8"));
  previewFinalRoute("/blog/:slug", (c, look) => pages.blogPostHtml(originOf(c), c.req.param("slug"), look));
  previewFinalRoute("/vs", (c, look) => growth.comparisonsIndexHtml(originOf(c), look));
  app.get("/alternatives/:slug", (c) => {
    const target = MOVED_PATHS[`/alternatives/${c.req.param("slug")}`];
    return target ? c.redirect(`${target}#switching`, 301) : c.notFound();
  });
  previewFinalRoute("/integrations", (c, look) => growth.integrationsIndexHtml(originOf(c), c.env, look));
  previewFinalRoute("/integrations/:slug", (c, look) =>
    growth.integrationHtml(originOf(c), c.req.param("slug"), c.env, look)
  );
  previewFinalRoute("/glossary", (c, look) => growth.glossaryIndexHtml(originOf(c), look));
  previewFinalRoute("/glossary/:slug", (c, look) => growth.glossaryTermHtml(originOf(c), c.req.param("slug"), look));
  previewFinalRoute("/templates", (c) => growth.templatesIndexHtml(originOf(c)));
  previewFinalRoute("/templates/:slug", (c, look) => growth.templateHtml(originOf(c), c.req.param("slug"), look));
  app.get("/templates/:slug/:file", (c) => {
    const file = growth.templateDownload(c.req.param("slug"), c.req.param("file"));
    if (!file) return c.notFound();
    return textResponse(file.body, file.contentType, {
      "content-disposition": `attachment; filename="${file.filename}"`,
      "x-robots-tag": "noindex"
    });
  });
  previewFinalRoute("/demo", (c, look) => pages.demoHtml(originOf(c), look));
  previewFinalRoute("/check", (c, look) =>
    checkHtml(originOf(c), { teaser: teaserReportsOn(c.env), url: c.req.query("url"), ...look })
  );
  previewFinalRoute("/methodology", (c, look) => pages.methodologyHtml(originOf(c), c.env, look));
  previewFinalRoute(
    "/pricing",
    async (c, look) =>
      pages.pricingHtml(
        originOf(c),
        ...(await Promise.all([
          Promise.all([
            loadPublicPlans(c.env, { country: dodoCountryFromRequest(c.req.raw) }).then((pricing) =>
              pricingWithExperiments(c.req.raw, c.env, pricing)
            ),
            linkGraphReady(c.env)
          ]).then(([pricing, backlinksOn]) => ({ ...pricing, backlinksOn })),
          approvedQuotes(c.env)
        ])),
        look
      ),
    { "cache-control": "private, max-age=300", vary: "cf-ipcountry" }
  );
  previewFinalRoute("/small-business-seo-audit", (c, look) => pages.smallBusinessSeoAuditHtml(originOf(c), look));
  previewFinalRoute("/wordpress-seo-audit", async (c, look) =>
    (await platformPages()).wordpressSeoAuditHtml(originOf(c), c.env, look)
  );
  previewFinalRoute("/webflow-seo-audit", async (c, look) =>
    (await platformPages()).webflowSeoAuditHtml(originOf(c), c.env, look)
  );
  app.get("/refunds", (c) => c.redirect("/terms#refunds", 301));
  app.get("/bot", (c) => c.redirect("/docs/crawler", 301));
  for (const path of ["/help", "/help/", "/faq"]) app.get(path, (c) => c.redirect("/docs", 301));
  app.get("/help/:slug", (c) => c.redirect(`/docs/${encodeURIComponent(c.req.param("slug"))}`, 301));
  app.get("/report/:id", (c) => c.redirect(`/beta/reports/${encodeURIComponent(c.req.param("id"))}`, 301));
  app.get("/refund-policy", (c) => c.redirect("/terms#refunds", 301));
  previewFinalRoute("/rendered-vs-static-seo-audit", (c, look) => pages.renderedVsStaticAuditHtml(originOf(c), look));
  previewFinalRoute("/ai-answer-readiness", (c, look) => pages.aiAnswerReadinessHtml(originOf(c), c.env, look));
  previewFinalRoute("/shopify-seo-audit", (c, look) => pages.shopifySeoAuditHtml(originOf(c), look));
  previewFinalRoute("/tools", (c, look) => toolsIndexHtml(originOf(c), look));
  previewFinalRoute("/about", (c, look) => pages.aboutHtml(originOf(c), look));
  previewFinalRoute("/security", (c, look) => securityHtml(originOf(c), look));
  app.get("/security/questionnaire.csv", () =>
    textResponse(securityQuestionnaireCsv(), "text/csv; charset=utf-8", {
      "content-disposition": 'attachment; filename="seo-fix-kit-security-questionnaire.csv"'
    })
  );
  for (const path of ["/trust", "/trust-center"]) app.get(path, (c) => c.redirect("/security", 301));
  previewFinalRoute("/accessibility", (c, look) => accessibilityHtml(originOf(c), look));
  async function listedPrices(env) {
    const keys = [OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE];
    const listed = await Promise.all(keys.map((key) => listedPlanPrice(env, key).catch(() => null)));
    return Object.fromEntries(
      keys.map((key, index) => [key, listedPriceLabel(listed[index])]).filter(([, label]) => label)
    );
  }

  async function featurePrices(env) {
    const [plans, fixPack, earlyBird] = await Promise.all([
      listedPrices(env),
      listedPlanPrice(env, OFFER_KEYS.FIX_PACK).catch(() => null),
      advertisedEarlyBird(env).catch(() => null)
    ]);
    return {
      pro: plans[OFFER_KEYS.MONITORING],
      agency: plans[OFFER_KEYS.AGENCY_WORKSPACE],
      fixPack: dodoFixPackProductId(env) ? listedPriceLabel(fixPack) : "",
      earlyBird: dodoFixPackProductId(env) ? earlyBird : null
    };
  }

  previewFinalRoute("/features", (c, look) => pages.featuresIndexHtml(originOf(c), look));
  previewFinalRoute("/features/:slug", async (c, look) => {
    const slug = c.req.param("slug");
    if (!FEATURE_PAGES.some((page) => page.slug === slug)) return null;
    const mail = mailProvidersOn(c.env);
    const [prices, linkGraph] = await Promise.all([
      featurePrices(c.env),
      slug === "link-outreach" ? linkGraphReady(c.env) : false
    ]);
    return pages.featurePageHtml(originOf(c), slug, c.env, look, prices, {
      mailbox: mail.google || mail.microsoft,
      linkGraph
    });
  });
  previewFinalRoute("/vs/:slug", async (c, look) => {
    const slug = c.req.param("slug");
    const priced = COMPARISONS.some((item) => item.slug === slug && item.costs);
    return pages.comparisonHtml(originOf(c), slug, look, priced ? await listedPrices(c.env) : {});
  });
  previewFinalRoute(AGENCY_TOOLS_PATH, async (c, look) =>
    agencyToolsHtml(originOf(c), look, await listedPrices(c.env))
  );
  previewFinalRoute("/agencies", async (c, look) =>
    agenciesHtml(originOf(c), c.env, await listedPrices(c.env), {
      ...look,
      freeFix: { sent: c.req.query("request") === "sent" }
    })
  );
  app.get(
    "/agencies/free-fix",
    () =>
      new Response(null, {
        status: 303,
        headers: secureHeaders({ Location: "/agencies#free-fix", "cache-control": "no-store" })
      })
  );
  app.get(AGENCY_BOOKING_PATH, (c) => {
    const bookingUrl = agencyBookingUrl(c.env);
    if (!bookingUrl) return c.notFound();
    return new Response(null, {
      status: 303,
      headers: secureHeaders({
        Location: agencyBookingTarget(bookingUrl, { sites: c.req.query("sites"), tool: c.req.query("tool") }),
        "cache-control": "no-store",
        "x-robots-tag": "noindex"
      })
    });
  });
  app.post("/agencies/free-fix", async (c) => {
    const refused = crossSiteRefusal(c.req.raw, c.env);
    if (refused) return refused;
    const result = await freeFixRequest(c.req.raw, c.env);
    if (result.sent)
      return new Response(null, {
        status: 303,
        headers: secureHeaders({ Location: "/agencies?request=sent", "cache-control": "no-store" })
      });
    const newLook = c.get("look") === "new";
    const html = withLiveReportDomainClaims(
      withLiveCmsClaims(
        agenciesHtml(originOf(c), c.env, await listedPrices(c.env), { newLook, freeFix: result }),
        c.env
      ),
      c.env
    );
    const response = textResponse(
      newLook
        ? withServerLook(html, {
            final: true,
            origin: new URL(c.req.url).origin,
            path: "/agencies",
            shape: withPageShape
          })
        : html,
      "text/html; charset=utf-8",
      { "cache-control": "no-store", "x-robots-tag": "noindex" }
    );
    return new Response(response.body, { status: result.status, headers: response.headers });
  });
  previewFinalRoute("/press", async (c, look) => pressHtml(originOf(c), await listedPrices(c.env), look));
  previewFinalRoute("/ai-prompts", (c, look) => aiPromptsHtml(originOf(c), look));
  previewFinalRoute("/agent-skills", (c, look) => agentSkillsHtml(originOf(c), look));
  previewFinalRoute("/status", (c, look) => status.statusPage(originOf(c), c.env, look), {
    "cache-control": "no-store"
  });
  for (const tool of FREE_TOOLS)
    previewFinalRoute(`/tools/${tool.slug}`, (c, look) => toolPageHtml(originOf(c), tool, look));

  async function proofPage(c) {
    const look = { newLook: c.get("look") === "new" };
    const acceptsMarkdown =
      new URL(c.req.url).pathname === "/proof.md" || (c.req.header("accept") || "").includes("text/markdown");
    if (look.newLook && !acceptsMarkdown) c.set("lookFinal", true);
    if (acceptsMarkdown)
      return textResponse(
        pages.proofCaseMarkdown(originOf(c), await ownScoreHistory(c.env)),
        "text/markdown; charset=utf-8"
      );
    const [speed, quotes, history] = await Promise.all([
      ownSiteSpeed(c.env),
      approvedQuotes(c.env),
      ownScoreHistory(c.env)
    ]);
    return textResponse(pages.proofCaseHtml(originOf(c), speed, quotes, look, history), "text/html; charset=utf-8", {
      "cache-control": "public, max-age=900"
    });
  }
  app.get("/proof", proofPage);
  app.get("/proof.md", proofPage);

  function redirectTo(target, status) {
    return (c) => {
      const { search } = new URL(c.req.url);
      return new Response(null, { status, headers: secureHeaders({ Location: `${target}${search}` }) });
    };
  }
  app.get("/packages", redirectTo("/pricing", 301));
  app.get("/contact", redirectTo("/support", 301));
  for (const path of [
    "/login",
    "/signin",
    "/sign-in",
    "/signup",
    "/sign-up",
    "/register",
    "/dashboard",
    "/app",
    "/account"
  ]) {
    app.get(path, redirectTo("/beta", 302));
  }
}

export function registerLocalized(app, renderEnglishPage) {
  for (const path of LOCALIZED_PATHS) {
    app.use(path, async (c, next) => {
      await next();
      if (c.req.method !== "GET") return;
      const updated = await withPageHreflang(c.res, c.env, originOf(c), path);
      if (updated === c.res) return;
      c.res = undefined;
      c.res = updated;
    });
  }

  for (const lang of LOCALES) {
    app.get(`/${lang}`, async (c) =>
      (await isLocalizedPageReady(c.env, lang, "/")) ? c.redirect(`/${lang}/`, 301) : c.notFound()
    );
    for (const path of LOCALIZED_PATHS) {
      app.get(localizedPath(lang, path), async (c) => {
        const origin = originOf(c);
        const response = await localizedPageResponse({
          env: c.env,
          origin,
          lang,
          path,
          renderEnglish: renderEnglishPage(c.env, origin, c.req.raw.headers)
        });
        return response || c.notFound();
      });
    }
  }
}
