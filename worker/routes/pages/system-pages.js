import { SITE_TAGLINE } from "../../../shared/site-nav.js";
import { escapeHtml } from "../../../shared/html.js";
import { publicAssetHead, siteFooter, siteHeader } from "./layout.js";

const SYSTEM_THEME_SCRIPT = `
    <script nonce="__SFK_NONCE__">try{if(!document.documentElement.dataset.look&&matchMedia("(prefers-color-scheme: dark)").matches)document.documentElement.dataset.theme="dark"}catch(e){}</script>`;

const LOST_PAGE_STYLE = `      main { margin: 0 auto; max-width: 1120px; min-width: 0; padding: clamp(40px, 6vw, 72px) 22px 64px; }
      .lost { align-items: center; display: grid; gap: clamp(32px, 5vw, 64px); grid-template-columns: minmax(0, 1.1fr) minmax(0, .9fr); }
      h1 { font-size: var(--text-display); line-height: var(--leading-display); margin: 16px 0 20px; min-width: 0; overflow-wrap: break-word; }
      p { color: var(--ink-soft); font-size: 18px; line-height: 1.6; margin: 0; overflow-wrap: anywhere; }
      .links { align-items: center; display: flex; flex-wrap: wrap; gap: 12px; margin: 32px 0 0; min-width: 0; }
      .result { background: var(--card-bg); border: 1px solid var(--line); border-radius: var(--radius-xl); box-shadow: var(--shadow-lg); min-width: 0; overflow: hidden; }
      .result-bar { align-items: center; border-bottom: 1px solid var(--line); color: var(--ink-muted); display: flex; font-family: var(--font-mono); font-size: 12px; gap: 10px; padding: 12px 16px; }
      .result-bar i { background: var(--line-strong); border-radius: 50%; display: inline-block; height: 8px; width: 8px; }
      .result-body { display: grid; gap: 12px; padding: 20px; }
      .result-row { align-items: center; background: var(--surface-sunken); border: 1px solid var(--line); border-radius: var(--radius); display: flex; gap: 12px; justify-content: space-between; min-width: 0; padding: 12px 14px; }
      .result-row code { color: var(--ink); font-size: 13px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .result-row .chip { flex: none; white-space: nowrap; }
      .chip { border-radius: var(--radius-full); flex: none; font-size: 12px; font-weight: 600; padding: 3px 9px; }
      .chip-bad { background: var(--error-surface); color: var(--error); }
      .chip-ok { background: var(--success-surface); color: var(--success); }
      .result-fix { color: var(--ink-muted); font-size: 14px; }
      .result-fix strong { color: var(--ink); font-weight: 600; }
      @media (max-width: 860px) { .lost { grid-template-columns: 1fr; } .result { margin: 0; } }
      @media (max-width: 520px) { .links { align-items: stretch; flex-direction: column; } .links .btn { width: 100%; } .result-bar { gap: 6px; padding: 12px; } .result-bar span { white-space: nowrap; } .result-body { padding: 14px; } .result-row { padding: 10px 12px; } .result-row code { overflow-wrap: anywhere; white-space: normal; } }
`;

// upstream: https://developers.cloudflare.com/workers/static-assets/routing/ — Cloudflare serves dist/404.html for unknown paths when "not_found_handling" is "404-page".
export function notFoundHtml(origin = "") {
  const description =
    "This page does not exist on SEO Fix Kit. Go to the homepage, check a page for free, or contact support.";
  return `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Page not found - SEO Fix Kit</title>
    <meta name="description" content="${description}" />
    <meta name="robots" content="noindex, nofollow" />
    <link rel="canonical" href="https://seofixkit.com/" />${publicAssetHead("https://seofixkit.com", { chat: false, followsDark: true })}${SYSTEM_THEME_SCRIPT}
    <style>
${LOST_PAGE_STYLE}    </style>
  </head>
  <body class="error-page" data-site-header>
    ${siteHeader(origin)}
    <main class="hero-light" id="main">
      <section class="lost">
        <div class="enter">
          <p class="kicker">404 · Page not found</p>
          <h1>Nothing to fix here.</h1>
          <p>We couldn’t find that page. It may have moved, or the link may be out of date.</p>
          <nav class="links" aria-label="Alternative pages">
            <a class="btn btn-primary" href="${origin}/">Go to homepage</a>
            <a class="btn btn-secondary" href="${origin}/check">Check a page</a>
            <a class="btn btn-ghost" href="${origin}/support">Contact support</a>
          </nav>
        </div>
        <figure class="result enter" style="--enter-delay: 120ms" aria-label="This address, checked">
          <div class="result-bar"><i></i><i></i><i></i><span>seofixkit.com · 1 page checked</span></div>
          <div class="result-body">
            <div class="result-row"><code data-lost-path>/this-page</code><span class="chip chip-bad">404</span></div>
            <div class="result-row"><code>Linked from somewhere</code><span class="chip chip-bad">Broken link</span></div>
            <div class="result-row"><code>seofixkit.com/</code><span class="chip chip-ok">200 OK</span></div>
            <p class="result-fix"><strong>Suggested fix:</strong> start from the homepage.</p>
          </div>
        </figure>
      </section>
    </main>
    ${siteFooter(origin)}
    <script nonce="__SFK_NONCE__">
      for (const el of document.querySelectorAll("[data-lost-path]")) el.textContent = location.pathname;
    </script>
  </body>
</html>`;
}

const ERROR_PAGE_STYLE = `      .chip-warn { background: var(--warning-surface); color: var(--warning); }
      .chip-plain { background: var(--surface-strong); color: var(--ink-soft); }
      .ref { color: var(--ink-muted); font-size: 15px; line-height: 1.6; margin: 24px 0 0; }
      .ref a { color: var(--ink); }
      .ref code { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: var(--radius-sm); color: var(--ink); font-family: var(--font-mono); font-size: 13px; padding: 2px 6px; user-select: all; white-space: nowrap; }
      .ref-copy { margin-left: 4px; vertical-align: baseline; }
`;

/** @param {string} title @param {string} description */
const errorPageHead = (title, description) => `
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)} - SEO Fix Kit</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <meta name="robots" content="noindex, nofollow" />${publicAssetHead("https://seofixkit.com", { rum: false, chat: false, followsDark: true })}${SYSTEM_THEME_SCRIPT}
    <style>
${LOST_PAGE_STYLE}${ERROR_PAGE_STYLE}    </style>`;

const COPY_REFERENCE_SCRIPT = `<script nonce="__SFK_NONCE__">
      for (const button of document.querySelectorAll("[data-copy-ref]")) {
        if (!navigator.clipboard) continue;
        button.hidden = false;
        button.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(button.dataset.copyRef);
            button.textContent = "Copied";
          } catch {
            button.textContent = "Select and copy";
          }
        });
      }
    </script>`;

/** @param {{ origin?: string, path?: string, retryHref?: string, reference?: string }} [options] */
export function serverErrorHtml({ origin = "", path = "/", retryHref = path, reference = "" } = {}) {
  const ref = escapeHtml(reference);
  return `<!doctype html>
<html lang="en" data-theme="light">
  <head>${errorPageHead("Something went wrong", "SEO Fix Kit hit an error loading this page. Try again in a moment, or check the status page.")}
  </head>
  <body class="error-page" data-site-header>
    ${siteHeader(origin)}
    <main class="hero-light" id="main">
      <section class="lost">
        <div class="enter">
          <p class="kicker">500 · Server error</p>
          <h1>Something went wrong on our end.</h1>
          <p>This page hit an error on our server. It wasn’t anything you did. Try again in a moment; most errors like this clear up on their own.</p>
          <nav class="links" aria-label="What to do next">
            <a class="btn btn-primary" href="${escapeHtml(retryHref)}">Try again</a>
            <a class="btn btn-secondary" href="${origin}/">Go to homepage</a>
            <a class="btn btn-ghost" href="${origin}/status">System status</a>
          </nav>${
            ref
              ? `
          <p class="ref">Still not working? Email <a href="mailto:support@seofixkit.com?subject=${encodeURIComponent(`Error ${reference}`)}">support@seofixkit.com</a> and quote reference <code>${ref}</code><button class="btn btn-ghost btn-sm ref-copy" type="button" data-copy-ref="${ref}" hidden>Copy</button></p>`
              : ""
          }
        </div>
        <figure class="result enter" style="--enter-delay: 120ms" aria-label="This request, checked">
          <div class="result-bar"><i></i><i></i><i></i><span>seofixkit.com · 1 request</span></div>
          <div class="result-body">
            <div class="result-row"><code>${escapeHtml(path)}</code><span class="chip chip-bad">500</span></div>
            <div class="result-row"><code>Your connection</code><span class="chip chip-ok">OK</span></div>
            <div class="result-row"><code>Our server</code><span class="chip chip-bad">Error logged</span></div>
            <p class="result-fix"><strong>Suggested fix:</strong> try again in a minute.</p>
          </div>
        </figure>
      </section>
    </main>
    ${siteFooter(origin)}
    ${COPY_REFERENCE_SCRIPT}
  </body>
</html>`;
}

/** @param {number} seconds */
function roughWait(seconds) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 90) return minutes === 1 ? "about a minute" : `about ${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  return hours === 1 ? "about an hour" : `about ${hours} hours`;
}

/** @param {number} seconds */
function shortWait(seconds) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes < 90 ? `~${minutes} min` : `~${Math.round(minutes / 60)} h`;
}

/** @param {string} origin */
const maintenanceHeader = (origin) => `<a class="site-skip" href="#main">Skip to content</a>
    <header class="site-header">
      <div class="site-header-inner">
        <span class="brand">SEO Fix Kit</span>
        <div class="site-header-actions" style="margin-left: auto">
          <a class="btn btn-secondary btn-sm" href="${origin}/status">System status</a>
        </div>
      </div>
    </header>`;

const maintenanceFooter = () => `<footer class="site-foot">
        <div class="site-foot-brand">
          <span class="brand">SEO Fix Kit</span>
          <p>${SITE_TAGLINE}</p>
        </div>
      </footer>`;

export function maintenanceHtml({ origin = "", retryHref = "/", retryAfterSeconds = 600 } = {}) {
  const wait = roughWait(retryAfterSeconds);
  return `<!doctype html>
<html lang="en" data-theme="light">
  <head>${errorPageHead("Down for maintenance", "SEO Fix Kit is down for planned maintenance and will be back shortly.")}
  </head>
  <body class="error-page" data-site-header>
    ${maintenanceHeader(origin)}
    <main class="hero-light" id="main">
      <section class="lost">
        <div class="enter">
          <p class="kicker">503 · Planned maintenance</p>
          <h1>We’ll be right back.</h1>
          <p>SEO Fix Kit is down for planned maintenance. We expect to be back in ${wait}. Your account and reports are untouched while we work.</p>
          <nav class="links" aria-label="What to do next">
            <a class="btn btn-primary" href="${escapeHtml(retryHref)}">Try again</a>
            <a class="btn btn-secondary" href="${origin}/status">System status</a>
            <a class="btn btn-ghost" href="mailto:support@seofixkit.com">Email support</a>
          </nav>
          <p class="ref" data-auto-retry="${Math.max(30, Math.round(retryAfterSeconds))}">This page tries again by itself, so you can leave it open.</p>
        </div>
        <figure class="result enter" style="--enter-delay: 120ms" aria-label="Service state">
          <div class="result-bar"><i></i><i></i><i></i><span>seofixkit.com · status</span></div>
          <div class="result-body">
            <div class="result-row"><code>App and API</code><span class="chip chip-warn">Paused</span></div>
            <div class="result-row"><code>Your data</code><span class="chip chip-ok">Untouched</span></div>
            <div class="result-row"><code>Expected back</code><span class="chip chip-plain">${shortWait(retryAfterSeconds)}</span></div>
            <p class="result-fix"><strong>Live updates:</strong> <a href="${origin}/status">seofixkit.com/status</a></p>
          </div>
        </figure>
      </section>
    </main>
    ${maintenanceFooter()}
    <script nonce="__SFK_NONCE__">
      for (const el of document.querySelectorAll("[data-auto-retry]")) {
        setTimeout(() => location.reload(), Number(el.dataset.autoRetry) * 1000);
      }
    </script>
  </body>
</html>`;
}
