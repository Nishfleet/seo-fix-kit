import { OFFER_CATALOG, OFFER_KEYS } from "../../shared/offers.js";
import { SUPPORT_REPLY_PROMISE } from "../../shared/support-promise.js";
import { publicProductPageHtml } from "./pages.js";

const priceOf = (key) => OFFER_CATALOG.find((offer) => offer.key === key)?.priceRange || "";
const agencyLimits = () => OFFER_CATALOG.find((offer) => offer.key === OFFER_KEYS.AGENCY_WORKSPACE)?.limits || {};

function securityHtml(origin) {
  return publicProductPageHtml({
    origin,
    path: "/security",
    title: "Security",
    description:
      "How SEO Fix Kit protects accounts, connected sites and report data: email-link sign-in, encrypted tokens, site verification, deletion and disclosure.",
    eyebrow: "Security",
    heading: "Security: how we look after your sites and data.",
    lead: "SEO Fix Kit reads public pages, and only touches your site or your Google data when you connect it. Here is what we do to keep that safe, stated plainly.",
    body: `
      <section class="band">
        <h2>Accounts and sign-in</h2>
        <ul class="check-list">
          <li><strong>No passwords to steal.</strong> You sign in with a one-time link sent to your email. The session cookie is HttpOnly and SameSite=Strict, so page scripts and other sites can't read or send it.</li>
          <li><strong>Only verified sites get full audits.</strong> Site audits, monitoring and fixes run only on sites you prove you own, with a meta tag, a DNS record or a file.</li>
          <li><strong>API keys are stored hashed.</strong> We keep a SHA-256 hash of each key, never the key itself, and you can revoke one at any time.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Connected accounts</h2>
        <ul class="check-list">
          <li><strong>Encrypted tokens.</strong> Access tokens for Google, Bing, GitHub, Shopify, WordPress and Webflow are encrypted with AES-GCM before they are stored, and used only for the site you connected.</li>
          <li><strong>Read-only where possible.</strong> Search Console and Analytics access is read-only. Fixes to your site are written only after you approve each one, and each can be undone.</li>
          <li><strong>Disconnect any time.</strong> Disconnecting deletes the token; for Google we also revoke our access at Google.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Infrastructure and data</h2>
        <ul class="check-list">
          <li><strong>Runs on Cloudflare.</strong> The app, database, file storage, email and browser rendering run on Cloudflare, with HTTPS everywhere and strict security headers.</li>
          <li><strong>Payments never touch us.</strong> Dodo Payments handles checkout as merchant of record. We never see or store card details.</li>
          <li><strong>Short retention.</strong> Reports expire after 30 days unless they belong to a paid Fix Pack. Error logs are kept for 7 days. Details are in the <a href="${origin}/privacy">privacy policy</a>.</li>
          <li><strong>Delete everything yourself.</strong> Deleting your account under Billing removes your reports, sites, connections and keys right away, apart from the payment records tax rules require.</li>
          <li><strong>Agencies and businesses</strong> can rely on our <a href="${origin}/dpa">data processing agreement</a>, which lists every subprocessor.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Report a vulnerability</h2>
        <p>Email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> with the details, or see <a href="${origin}/.well-known/security.txt">security.txt</a>. ${SUPPORT_REPLY_PROMISE.security}, keep you updated while we fix it, and won't take action against good-faith research that avoids other people's data and doesn't disrupt the service. Live service health is on the <a href="${origin}/status">status page</a>.</p>
      </section>`
  });
}

function agenciesHtml(origin) {
  const limits = agencyLimits();
  const price = priceOf(OFFER_KEYS.AGENCY_WORKSPACE);
  return publicProductPageHtml({
    origin,
    path: "/agencies",
    title: "SEO Audits for Agencies",
    description: `White-label SEO audits with proof: your logo and domain on client reports, ${limits.clientSites} client sites, ${limits.teamSeats} team seats and a lead-capture audit widget${price ? `, for ${price}` : ""}.`,
    eyebrow: "For agencies",
    heading: "Client SEO audits under your brand, with proof each fix worked.",
    lead: "Show clients what is wrong, fix it, and send a rerun that proves it is fixed. Agency Workspace puts your name on every report and gives your team one place to run client sites.",
    softwareDescription:
      "White-label SEO audit software for agencies: branded client reports and PDFs, client share links, team seats, a lead-capture audit widget and reruns that confirm fixes.",
    body: `
      <section class="grid three" aria-label="What you get">
        <article class="panel proof"><strong>Your brand on every report</strong><p>Your logo, colours and domain on client reports, share links and PDFs, on up to ${limits.reportDomains} report domains.</p></article>
        <article class="panel"><strong>${limits.clientSites} client sites, ${limits.teamSeats} seats</strong><p>Weekly monitoring on every client site, and teammates who work in the same workspace.</p></article>
        <article class="panel"><strong>A widget that finds clients</strong><p>Put the audit widget on your site. Visitors check their own site, and you get their email, score and problem count.</p></article>
      </section>
      <section class="band">
        <h2>Why agencies use it</h2>
        <ul class="check-list">
          <li><strong>Proof, not promises.</strong> Each fix is confirmed by a fresh audit of the live page, so the client sees before and after, not a ticked box.</li>
          <li><strong>Fewer false alarms to explain.</strong> Pages are checked in a real browser, so problems a raw-HTML crawler would invent are ruled out before they reach the client.</li>
          <li><strong>Fix files for every report.</strong> The exact change for each problem, ready for your developers or for one-click apply on supported platforms.</li>
          <li><strong>Client share links.</strong> Up to ${limits.clientLinksPerReport} links per report, so each stakeholder gets their own and you can revoke it.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Start</h2>
        <p>${price ? `Agency Workspace is ${price}, cancel any time. ` : ""}See <a href="${origin}/pricing#plans">pricing</a>, or try the <a href="${origin}/check">free page check</a> on a client site first. Running more sites, or want to resell? Email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>.</p>
      </section>`,
    faq: [
      {
        q: "Can clients see SEO Fix Kit branding?",
        a: "No. Client reports, share links and PDFs carry your logo, colours and domain."
      },
      {
        q: "Do I need access to each client's site?",
        a: "Site audits run on sites you verify, with a meta tag, DNS record or file the client or you add once. The free page check works on any public page."
      }
    ]
  });
}

function pressHtml(origin) {
  return publicProductPageHtml({
    origin,
    path: "/press",
    title: "Press Kit",
    description: "SEO Fix Kit press kit: a short description, the facts, logos and a contact for press and partners.",
    eyebrow: "Press kit",
    heading: "SEO Fix Kit, in brief.",
    lead: "SEO Fix Kit is an SEO audit that checks its own work. It renders every page in a real browser, lists the problems it can prove, gives the fix for each one, and reruns the audit to confirm the fix worked.",
    body: `
      <section class="band">
        <h2>Facts</h2>
        <ul class="check-list">
          <li>Launched in December 2026, operated from India, sold worldwide.</li>
          <li>Free one-page check with no account; site audits of up to 1,000 pages for verified sites.</li>
          <li>Pricing: a one-time Fix Pack per report, Pro at ${priceOf(OFFER_KEYS.MONITORING)} and Agency Workspace at ${priceOf(OFFER_KEYS.AGENCY_WORKSPACE)}. Current prices are on the <a href="${origin}/pricing">pricing page</a>.</li>
          <li>Built on Cloudflare. Payments by Dodo Payments as merchant of record.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Logos</h2>
        <ul class="check-list">
          <li><a href="${origin}/brand/logo.svg">Logo (SVG)</a> and <a href="${origin}/brand/logo-dark.svg">logo for dark backgrounds</a></li>
          <li><a href="${origin}/brand/mark.svg">Mark (SVG)</a>, <a href="${origin}/brand/mark-mono.svg">one-colour mark</a> and <a href="${origin}/brand/app-icon-512.png">app icon (PNG, 512 px)</a></li>
          <li><a href="${origin}/og-image.png">Product image (PNG)</a></li>
        </ul>
        <p>Please don't change the logo's colours or proportions.</p>
      </section>
      <section class="band">
        <h2>Contact</h2>
        <p>Press, partnerships and interviews: <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>. See it work on a real site: <a href="${origin}/proof">the case study</a> and <a href="${origin}/demo">a sample report</a>.</p>
      </section>`
  });
}

export { agenciesHtml, pressHtml, securityHtml };
