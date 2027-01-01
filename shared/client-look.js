import { colorContrast } from "./email-layout.js";

export const CLIENT_LOOK_SCRIPT = `<script nonce="__SFK_NONCE__">try{if(window.localStorage.getItem("seofixkit-look")==="new")document.documentElement.dataset.look="new"}catch(e){}</script>`;

const N = ':root[data-look="new"]';

export const CLIENT_DARK = Object.freeze({
  page: "#0b131e",
  ink: "#e8edf4",
  muted: "#b0bccb",
  line: "#2a3749",
  soft: "#0f1825"
});

/** @param {string} hex a #rrggbb colour @param {number} amount 0 keeps it, 1 is white */
const mixWhite = (hex, amount) =>
  `#${[1, 3, 5]
    .map((start) => parseInt(hex.slice(start, start + 2), 16))
    .map((value) =>
      Math.round(value + (255 - value) * amount)
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;

/** @param {string} hex a brand colour picked against white @param {number} [min] the contrast it needs on the dark page */
export function darkReadable(hex, min = 4.5) {
  const color = /^#[0-9a-f]{6}$/i.test(String(hex || "")) ? String(hex).toLowerCase() : "#ffffff";
  for (let step = 0; step <= 20; step += 1) {
    const mixed = mixWhite(color, step / 20);
    if (colorContrast(mixed, CLIENT_DARK.page) >= min) return mixed;
  }
  return "#ffffff";
}

const D = ':root[data-look="new"][data-scheme="auto"]';

const CLIENT_DARK_CSS = `
  ${D} { color-scheme: light dark; }
  @media screen and (prefers-color-scheme: dark) {
    ${D} { color-scheme: dark; --ink: ${CLIENT_DARK.ink}; --muted: ${CLIENT_DARK.muted}; --line: ${CLIENT_DARK.line}; --soft: ${CLIENT_DARK.soft}; --paper: ${CLIENT_DARK.page}; background: ${CLIENT_DARK.page}; }
    ${D} .shell { background: ${CLIENT_DARK.page}; border-radius: 0; box-shadow: none; margin: 0 auto; min-height: 100vh; }
    ${D} a, ${D} .cl-move .cl-after, ${D} .score-card strong, ${D} .cl-score-value, ${D} .cl-fixes strong { color: var(--brand-ink); }
    ${D} .cl-move i, ${D} .cl-spark { color: var(--accent-ink); }
    ${D} :is(input, textarea, button, a, summary):focus-visible { outline-color: var(--brand-ink); }
    ${D} .cta, ${D} .brand-logo, ${D} .cl-head-actions :is(a, button) { box-shadow: 0 0 0 1px rgb(255 255 255 / 20%); color: #fff; }
    ${D} .cl-head-actions :is(a, button) + button { box-shadow: none; color: var(--ink); }
    ${D} .brand-logo:has(img) { box-shadow: none; }
    ${D} .notice { background: var(--soft); }
    ${D} .scope .cl-sev-critical { color: color-mix(in srgb, #c23a2f 45%, #fff); }
    ${D} .scope .cl-sev-warning { color: color-mix(in srgb, #c27a12 55%, #fff); }
  }`;

export const CLIENT_LOOK_CSS = `<style>
  ${N} { --ink: #1a2b42; --muted: #45566d; --line: #dbe2eb; --soft: #f5f7fa; background: #fff; font-size: 14px; }
  ${N} body { -webkit-font-smoothing: antialiased; }
  ${N} a { font-weight: 600; }
  ${N} button { border-radius: 6px; font-size: 14px; font-weight: 600; min-height: 36px; padding: 0 14px; }
  ${N} input, ${N} textarea { font-size: 14px; }
  ${N} .shell { margin: 0 auto; max-width: 960px; min-height: 100vh; padding: 24px 32px 64px; }
  ${N} .brand-header { border-bottom: 1px solid var(--line); gap: 12px; padding-bottom: 16px; }
  ${N} .brand-lockup { gap: 10px; }
  ${N} .brand-logo { border-radius: 6px; flex-basis: 32px; font-size: 13px; height: 32px; width: 32px; }
  ${N} .brand-lockup .brand-logo { color: #fff; display: inline-flex; font-size: 12px; font-weight: 600; margin: 0; }
  ${N}:has(.brand-logo[data-stock]) { --brand: #0f7a56; --brand-ink: ${darkReadable("#0f7a56")}; }
  ${N} .brand-logo[data-stock] { background: none; box-shadow: none; }
  ${N} .brand-lockup strong { font-size: 15px; font-weight: 600; }
  ${N} .brand-lockup span { font-size: 12px; margin-top: 0; }
  ${N} .cover { gap: 24px; grid-template-columns: minmax(0, 1fr) auto; padding: 40px 0 24px; }
  ${N} .cover h1 { font-size: 32px; font-weight: 600; letter-spacing: -0.01em; line-height: 1.2; margin: 0 0 8px; }
  ${N} .cover p { font-size: 15px; line-height: 1.55; }
  ${N} .client-line { color: var(--muted) !important; font-weight: 500; margin-bottom: 8px !important; }
  ${N} .client-line:has(+ .client-host) { margin-bottom: 0 !important; }
  ${N} .client-host { font-size: 14px; font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  ${N} .eyebrow { color: var(--muted) !important; font-size: 13px !important; font-weight: 500; letter-spacing: 0; margin: 0 0 6px !important; text-transform: none; }
  ${N} .score-card { align-items: flex-end; background: none; border: 0; border-inline-start: 1px solid var(--line); border-radius: 0; color: var(--ink); justify-content: flex-start; min-height: 0; padding: 0 0 0 24px; text-align: end; }
  ${N} .score-card span, ${N} .score-card small { color: var(--muted); font-size: 13px; font-weight: 500; }
  ${N} .score-card strong { color: var(--brand); font-size: 48px; font-weight: 600; letter-spacing: -0.02em; line-height: 1; margin: 6px 0 0; }
  ${N} .meta-grid { border-top: 1px solid var(--line); gap: 0; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); margin: 0; }
  ${N} .metric { background: none; border: 0; border-inline-start: 1px solid var(--line); border-radius: 0; padding: 14px 16px; }
  ${N} .metric:first-child { border-inline-start: 0; padding-inline-start: 0; }
  ${N} .meta-grid.cl-history { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  @media screen and (max-width: 780px) {
    ${N} .meta-grid.cl-history { grid-template-columns: repeat(6, minmax(0, 1fr)); }
    ${N} .cl-history .metric:nth-child(4) { border-inline-start: 0; padding-inline-start: 0; }
  }
  ${N} .metric strong { font-size: 20px; font-weight: 600; overflow-wrap: anywhere; }
  ${N} .metric span { font-size: 13px; font-weight: 500; margin-top: 2px; }
  ${N} .section { padding: 28px 0; }
  ${N} .section-title { margin-bottom: 12px; }
  ${N} .section h2 { font-size: 20px; font-weight: 600; letter-spacing: -0.005em; }
  ${N} .section h3 { font-size: 15px; font-weight: 600; margin: 20px 0 8px; }
  ${N} .section p, ${N} .finding p, ${N} .repair-list p { font-size: 14px; line-height: 1.55; }
  ${N} .summary-note { border-inline-start-width: 2px; }
  ${N} .actions a { border-radius: 6px; font-size: 14px; min-height: 36px; padding: 0 12px; }
  ${N} .repair-list, ${N} .finding-list, ${N} .scope, ${N} .portal-list, ${N} .portal-fixes { border-top: 1px solid var(--line); gap: 0; padding-inline-start: 0; }
  ${N} .repair-list { list-style: none; }
  ${N} .repair-list li, ${N} .finding, ${N} .scope li, ${N} .portal-list li, ${N} .portal-fix { background: none; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; padding: 14px 0; }
  ${N} :is(.repair-list, .finding-list, .scope, .portal-list, .portal-fixes) > :last-child { border-bottom: 0; }
  ${N} .repair-list strong, ${N} .finding strong, ${N} .scope strong { font-size: 14px; font-weight: 600; margin-bottom: 2px; }
  ${N} .repair-list span, ${N} .finding-meta, ${N} .scope span { font-size: 13px; font-weight: 400; margin-bottom: 4px; }
  ${N} .scope p, ${N} .repair-list p, ${N} .finding p { margin: 4px 0 0; }
  ${N} .finding h3 { font-size: 15px; margin: 0 0 4px; }
  ${N} .portal-list li { padding: 12px 0; }
  ${N} .portal-fix-head strong { font-size: 14px; font-weight: 600; }
  ${N} .portal-fix-actions summary { border-radius: 6px; font-size: 14px; font-weight: 600; min-height: 36px; padding: 0 14px; }
  ${N} .badge { background: var(--soft); border: 1px solid var(--line); color: var(--muted); font-size: 12px; font-weight: 500; padding: 2px 8px; text-transform: capitalize; }
  ${N} .badge-critical { background: color-mix(in srgb, #c23a2f 10%, #fff); border-color: color-mix(in srgb, #c23a2f 30%, #fff); color: color-mix(in srgb, #c23a2f 80%, #000); }
  ${N} .badge-warning { background: color-mix(in srgb, #c27a12 10%, #fff); border-color: color-mix(in srgb, #c27a12 30%, #fff); color: color-mix(in srgb, #c27a12 65%, #000); }
  ${N} .cl-lead { padding-bottom: 20px; }
  ${N} .cl-lead p { margin-top: 0; }
  ${N} th { font-size: 12px; font-weight: 500; text-transform: none; }
  ${N} th, ${N} td { padding: 10px 12px 10px 0; }
  ${N} .price strong { color: var(--ink); font-size: 32px; font-weight: 600; }
  ${N} .cta { border-radius: 6px; font-size: 14px; font-weight: 600; min-height: 40px; padding: 0 16px; }
  ${N} .notice { border: 1px solid var(--line); border-radius: 6px; padding: 12px 14px; }
  ${N} .portal-form, ${N} .password-form { max-width: 380px; }
  ${N} .password-form { background: none; border: 0; padding: 0; }
  ${N} .password-form .hint { font-size: 13px; margin-top: 8px; }
  ${N} .portal-form label, ${N} .password-form label { font-size: 14px; font-weight: 500; }
  ${N} .portal-form input, ${N} .password-form input, ${N} .intake-form input, ${N} .intake-form textarea, ${N} .portal-reject textarea { border-color: var(--line); border-radius: 6px; min-height: 40px; }
  ${N} .portal-form button { justify-self: start; }
  ${N} :is(input, textarea, button, a, summary):focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
  ${N} footer { font-size: 13px; }
  ${N} .brand-header + .section { border-top: 0; padding-top: 40px; }
  ${N} .source-note + :is(ul, ol), ${N} .impl-line + .source-note { margin-bottom: 12px; }
  ${N} form.section button { background: #fff; border: 1px solid var(--line); color: var(--ink); }
  .nl-only { display: none; }
  ${N} .nl-only { display: revert; }
  ${N} .brand-lockup .nl-only { display: block; }
  ${N} .pages-table td:first-child { overflow-wrap: anywhere; }
  ${N} .pages-table .cl-num { white-space: nowrap; width: auto; }
  ${N} .pages-table .cl-problems { padding-inline-end: 16px; }
  ${N} .eyebrow { color: var(--muted) !important; font-weight: 600; }
  ${N} .cover:has(+ .cl-top) .score-card, ${N} .shell > .meta-grid:not(.proposal-meta), ${N} .shell > .meta-grid:not(.proposal-meta) + .source-note, ${N} .cl-old, ${N} .cl-old + .source-note { display: none; }
  ${N} .cover:has(+ .cl-top) { grid-template-columns: minmax(0, 1fr); padding-bottom: 20px; }
  ${N} .cl-top { border-top: 1px solid var(--line); display: grid; gap: 32px; grid-template-columns: 220px minmax(0, 1fr); padding: 24px 0 28px; }
  ${N} .cl-score, ${N} .cl-site-score > div { display: grid; align-content: start; gap: 4px; }
  ${N} .cl-label { color: var(--muted); font-size: 13px; font-weight: 500; }
  ${N} .cl-score-value { color: var(--brand); font-size: 48px; font-weight: 600; letter-spacing: -0.02em; line-height: 1; }
  ${N} .cl-score-value small { color: var(--muted); font-size: 15px; font-weight: 500; letter-spacing: 0; margin-inline-start: 2px; }
  ${N} .cl-change { color: var(--ink); font-size: 13px; font-weight: 600; }
  ${N} .cl-change.cl-down { color: #c23a2f; }
  ${N} .cl-counts { color: var(--ink); font-size: 13px; margin-top: 8px; }
  ${N} .cl-count { white-space: nowrap; }
  ${N} .cl-source { color: var(--muted); font-size: 12px; margin-top: 8px; }
  ${N} .actions { gap: 8px; }
  ${N} .actions a[href$=".pdf"] { background: var(--brand); border-color: var(--brand); color: #fff; order: -1; }
  ${N} .cl-pages { color: var(--muted); font-size: 13px; line-height: 1.45; margin-top: 8px; }
  ${N} .cl-top h3 { font-size: 14px; font-weight: 600; margin: 0 0 10px; }
  ${N} .cl-top-main { display: grid; gap: 24px; min-width: 0; }
  ${N} .cl-bands ul, ${N} .cl-fixes ol { display: grid; gap: 8px; list-style: none; margin: 0; padding: 0; }
  ${N} .cl-band-row { align-items: center; display: grid; gap: 12px; grid-template-columns: 110px minmax(0, 1fr) auto; }
  ${N} .cl-band-label { color: var(--ink); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  ${N} .cl-band { display: flex; flex-wrap: wrap; gap: 2px; }
  ${N} .cl-band-count { color: var(--muted); font-size: 12px; white-space: nowrap; }
  ${N} .cl-sq { border-radius: 2px; display: inline-block; height: 10px; width: 10px; }
  ${N} .cl-critical { background: #c23a2f; }
  ${N} .cl-warning { background: #c27a12; }
  ${N} .cl-notice { background: color-mix(in srgb, #627189 40%, #dfe5ec); }
  ${N} .cl-fixed { background: #00915e; }
  ${N} .cl-clean { background: #dfe5ec; }
  ${N} .cl-key { align-items: center; color: var(--muted); display: flex; flex-wrap: wrap; font-size: 12px; gap: 4px 12px; margin: 10px 0 0; }
  ${N} .cl-key-item { align-items: center; display: inline-flex; gap: 4px; white-space: nowrap; }
  ${N} .cl-fixes li { align-items: baseline; border-bottom: 1px solid var(--line); display: grid; font-size: 14px; gap: 10px; grid-template-columns: 8px minmax(0, 1fr) auto; padding: 8px 0; }
  ${N} .cl-fixes li:last-child { border-bottom: 0; }
  ${N} .cl-fixes strong { color: var(--brand); font-size: 13px; font-weight: 600; }
  ${N} .cl-dot { border-radius: 999px; display: inline-block; height: 8px; transform: translateY(-1px); width: 8px; }
  ${N} .source-note { margin: 12px 0 4px; }
  ${N} .actions:has(a[href$=".pdf"]) [data-print] { display: none; }
  ${N} .cl-message h1, ${N} .cl-message h2 { font-size: 22px; letter-spacing: -0.01em; line-height: 1.3; margin: 6px 0 8px; }
  ${N} .cl-message p:not(.eyebrow) { color: var(--muted); font-size: 15px; margin: 0; }
  ${N} .cl-message .section-title { margin: 0; }
  ${N} .cl-note { color: var(--muted); font-size: 13px; margin: 0; }
  ${N} .cl-self-link { display: none; }
  ${N} .cl-site { display: grid; gap: 16px; margin-bottom: 16px; }
  ${N} .cl-site-score { align-items: end; display: flex; gap: 40px; justify-content: flex-start; padding-bottom: 4px; }
  ${N} .cl-spark { color: var(--accent); flex: none; }
  ${N} .cl-table th, ${N} .cl-table td { font-size: 14px; }
  ${N} .cl-table td { color: var(--ink); }
  ${N} .cl-num { text-align: end !important; width: 80px; }
  ${N} .cl-end { text-align: end !important; width: 140px; }
  ${N} .cl-table :is(th, td):last-child { padding-inline-end: 0; }
  ${N} .cl-trend { justify-items: start; }
  ${N} .cl-sev { text-transform: capitalize; }
  ${N} .scope :is(.cl-sev-critical, .cl-sev-warning) { font-weight: 600; }
  ${N} .scope .cl-sev-critical { color: color-mix(in srgb, #c23a2f 80%, #000); }
  ${N} .scope .cl-sev-warning { color: color-mix(in srgb, #c27a12 65%, #000); }
  ${N} .scope :is(.cl-sev-critical, .cl-sev-warning, .cl-sev-notice)::before { background: color-mix(in srgb, #627189 40%, #dfe5ec); border-radius: 999px; content: ""; display: inline-block; height: 8px; margin-inline-end: 5px; width: 8px; }
  ${N} .scope .cl-sev-critical::before { background: #c23a2f; }
  ${N} .scope .cl-sev-warning::before { background: #c27a12; }
  ${N} .cl-message .notice { background: none; border: 0; padding: 0; }
  ${N} .cl-message p.cl-again { font-size: 14px; margin-top: 16px; }
  ${N} .cl-hidden { clip: rect(0 0 0 0); height: 1px; overflow: hidden; position: absolute; width: 1px; }
  ${N} .shell { position: relative; }
  ${N} .cl-signout { border: 0; inset-inline-end: 32px; padding: 0; position: absolute; top: 22px; }
  ${N} .cl-signout button { min-height: 32px; }
  ${N} .proposal-meta .metric:first-child, ${N} .proposal-meta .metric:last-child { display: none; }
  ${N} .proposal-meta .metric:nth-child(2) { border-inline-start: 0; padding-inline-start: 0; }
  ${N} .proposal-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  ${N} .score-card > :not(.cl-move, .cl-move-label) { display: none; }
  ${N} .score-card .cl-move { align-items: baseline; display: flex; gap: 10px; }
  ${N} .cl-move b { color: var(--muted); font-size: 32px; font-weight: 600; }
  ${N} .cl-move i { color: var(--accent); font-size: 22px; font-style: normal; }
  ${N} .cl-move .cl-after { color: var(--brand); font-size: 48px; }
  ${N} .score-card .cl-move-label { color: var(--muted); font-size: 13px; font-weight: 500; margin-bottom: 6px; }
  ${N} .shell:has(.portal-form, .password-form, .cl-message) { align-items: center; display: flex; flex-direction: column; }
  ${N} .shell:has(.portal-form, .password-form, .cl-message) > .brand-header { border: 0; justify-content: center; margin-top: 48px; padding-bottom: 20px; width: 100%; }
  ${N} .shell:has(.portal-form, .password-form, .cl-message) > section { border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 1px 3px rgb(26 43 66 / 6%); max-width: 400px; padding: 28px; width: 100%; }
  ${N} .shell:has(.portal-form, .password-form, .cl-message) .cover { display: block; }
  ${N} .shell:has(.portal-form, .password-form, .cl-message) .cover h1 { font-size: 22px; }
  ${N} .shell:has(.portal-form, .password-form, .cl-message) :is(.portal-form, .password-form) { max-width: none; }
  ${N} .shell:has(.portal-form, .password-form, .cl-message) :is(.portal-form button, .password-form button) { justify-self: stretch; width: 100%; }
  ${N} .password-form { display: grid; gap: 8px; }
  ${N} .password-form label { margin-bottom: 0; }
  ${N} .password-form div { display: contents; }
  ${N} .password-form .hint { margin: 0; }
  ${N} :is(.portal-form, .password-form) button { margin-top: 4px; order: 1; }
  ${N} :is(.portal-form, .password-form) .error { color: #b3261e !important; font-size: 13px; font-weight: 500; margin: 0; }
  ${N} :is(.portal-form, .password-form) input[aria-invalid="true"] { border-color: #b3261e; }
  ${N} .portal-form input, ${N} .password-form input { width: 100%; }
  @media (max-width: 640px) {
    ${N} .cl-top { grid-template-columns: 1fr; gap: 20px; }
    ${N} .cl-band-row { grid-template-columns: 1fr auto; }
    ${N} .cl-band { grid-column: 1 / -1; grid-row: 2; }
    ${N} .cl-signout { inset-inline-end: 16px; top: 16px; }
    ${N} .shell:has(.portal-form, .password-form, .cl-message) > section { border: 0; box-shadow: none; padding: 8px 0; }
    ${N} .shell { padding: 16px 16px 48px; }
    ${N} .cover { grid-template-columns: minmax(0, 1fr); padding-top: 28px; }
    ${N} .cover h1 { font-size: 26px; }
    ${N} .score-card { align-items: flex-start; border-inline-start: 0; border-top: 1px solid var(--line); padding: 16px 0 0; text-align: start; }
    ${N} .meta-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    ${N} .actions .cta { justify-content: center; width: 100%; }
    ${N} .actions :is(a, button), ${N} .cl-head-actions :is(a, button) { min-height: 40px; }
    ${N} .metric { border-inline-start: 0; padding: 10px 0; }
    ${N} .pages-table .cl-phone-hide { display: none; }
    ${N} .cover h1[data-domain] { font-size: clamp(18px, calc((100vw - 40px) / (var(--cl-len) * 0.58)), 26px); white-space: nowrap; }
  }
  ${N} .cl-pdf-moved { display: none; }
  ${N} .cl-head-actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0 0; }
  ${N} .cl-head-actions :is(a, button) { align-items: center; background: var(--brand); border: 0; border-radius: 6px; cursor: pointer; color: #fff; display: inline-flex; font-size: 14px; font-weight: 600; min-height: 36px; padding: 0 12px; text-decoration: none; }
  ${N} .cl-head-actions :is(a, button) + button { background: transparent; border: 1px solid var(--line); color: var(--ink); }
  ${N} .actions:has(.cl-book-by) { column-gap: 12px; }
  ${N} .cl-book-by { color: var(--muted); font-size: 14px; }
${CLIENT_DARK_CSS}
</style>`;
