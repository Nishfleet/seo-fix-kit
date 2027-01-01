import { SHOPIFY_AUDIT_SAMPLE } from "./shopify-audit-sample.js";

export const SITE_NAV = [
  {
    label: "Product",
    id: "product",
    items: [
      { href: "/check", label: "Free page check", text: "Check one public page in a real browser. No account." },
      {
        href: "/demo",
        label: "Sample report",
        text: "Real engine output for a made-up 46-page site, with the evidence."
      },
      { href: "/proof", label: "Case study", text: "Our founder’s site, from 85 to 100 in two fixes." },
      {
        href: "/features/ai-answer-tracking",
        label: "AI answer tracking",
        text: "See which AI answers name you, and who they name instead."
      },
      {
        href: "/features/fix-pack",
        label: "Fix Pack",
        text: "Unlock one report’s fixes, with a rerun that confirms them."
      },
      {
        href: "/features/autopilot",
        label: "Autopilot",
        text: "Safe CMS fixes after each audit, checked on the live page."
      },
      {
        href: "/features/link-outreach",
        label: "Link outreach",
        text: "Who to ask for a link, and why each site is listed."
      },
      {
        href: "/features",
        label: "All features",
        text: "What each part of the product does, with its limits."
      }
    ]
  },
  {
    label: "Use cases",
    id: "use-cases",
    items: [
      {
        href: "/small-business-seo-audit",
        label: "Small business sites",
        text: "A plain audit for sites without an SEO team."
      },
      {
        href: "/rendered-vs-static-seo-audit",
        label: "JavaScript sites",
        text: "Compare raw HTML with the rendered page."
      },
      {
        href: "/ai-answer-readiness",
        label: "AI search readiness",
        text: "See what AI crawlers can read on your pages."
      },
      {
        href: "/shopify-seo-audit",
        label: "Shopify stores",
        text: `Problem counts from a real ${SHOPIFY_AUDIT_SAMPLE.completed}-store Shopify audit sample.`
      },
      {
        href: "/wordpress-seo-audit",
        label: "WordPress sites",
        text: "Check what themes and plugins output."
      },
      {
        href: "/webflow-seo-audit",
        label: "Webflow sites",
        text: "Check the published pages, CMS items included."
      }
    ]
  },
  { href: "/tools", label: "Free tools" },
  { href: "/methodology", label: "How it works" },
  { href: "/pricing", label: "Pricing" },
  { href: "/beta", label: "Sign in", kind: "sign-in" }
];

export const SITE_TAGLINE = "The SEO audit that checks its own work.";

export const SITE_FOOTER = [
  {
    title: "Product",
    links: [
      { href: "/check", label: "Free page check" },
      { href: "/demo", label: "Sample report" },
      { href: "/proof", label: "Case study" },
      { href: "/features", label: "Features" },
      { href: "/pricing", label: "Pricing" },
      { href: "/methodology", label: "How it works" },
      { href: "/integrations", label: "Integrations" }
    ]
  },
  {
    title: "Use cases",
    links: [
      { href: "/small-business-seo-audit", label: "Small business SEO audit" },
      { href: "/rendered-vs-static-seo-audit", label: "JavaScript SEO audit" },
      { href: "/ai-answer-readiness", label: "AI answer readiness" },
      { href: "/shopify-seo-audit", label: "Shopify SEO audit" },
      { href: "/agencies", label: "For agencies" }
    ]
  },
  {
    title: "Resources",
    links: [
      { href: "/tools", label: "Free SEO tools" },
      { href: "/docs", label: "Help and API docs" },
      { href: "/agent-skills", label: "Agent skills" },
      { href: "/ai-prompts", label: "AI prompts" },
      { href: "/blog", label: "Blog" },
      { href: "/glossary", label: "SEO glossary" },
      { href: "/templates", label: "Free templates" },
      { href: "/seo-myths", label: "SEO myths" },
      { href: "/vs", label: "Compare SEO tools" }
    ]
  },
  {
    title: "Company",
    links: [
      { href: "/about", label: "About" },
      { href: "/changelog", label: "Changelog" },
      { href: "/roadmap", label: "Roadmap" },
      { href: "/press", label: "Press kit" },
      { href: "/support", label: "Support" },
      { href: "/status", label: "Status" },
      { href: "/security", label: "Security" },
      { href: "/accessibility", label: "Accessibility" },
      { href: "/terms", label: "Terms" },
      { href: "/privacy", label: "Privacy" },
      { href: "/dpa", label: "DPA" }
    ]
  }
];
