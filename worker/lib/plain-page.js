import { escapeHtml } from "../../shared/html.js";

const ICON = `<svg class="mark" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#0f7a56"/>${[
  [10, 10, 0.22],
  [26, 10, 0.22],
  [42, 10, 1],
  [10, 26, 1],
  [26, 26, 0.22],
  [42, 26, 1],
  [10, 42, 0.22],
  [26, 42, 1],
  [42, 42, 0.22]
]
  .map(
    ([x, y, o]) =>
      `<rect x="${x}" y="${y}" width="12" height="12" rx="3.5" fill="#fff"${o < 1 ? ` fill-opacity="${o}"` : ""}/>`
  )
  .join("")}</svg>`;

const STYLE = `@font-face{font-family:Inter;font-style:normal;font-weight:100 900;font-display:swap;src:url(/fonts/inter-latin-wght-normal.woff2) format("woff2")}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:32px 16px;background:#f8f9f8;color:#0d1311;font:15px/1.55 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased;font-feature-settings:"cv11","ss01","ss03"}
main{width:100%;max-width:440px;background:#fff;border:1px solid #e5e8e6;border-radius:12px;padding:32px;overflow-wrap:anywhere}
.brand{display:flex;align-items:center;gap:10px;margin:0 0 28px;font-size:15px;font-weight:600;letter-spacing:-.012em}
.mark{width:24px;height:24px;flex:none}
h1{font-size:22px;line-height:1.25;letter-spacing:-.022em;margin:0 0 10px;font-weight:600}
p,li{color:#38433e;margin:0 0 12px}
ul{padding-left:20px;margin:0 0 12px}
strong{color:#0d1311;font-weight:600}
a{color:#0b6b4b;text-decoration:none;font-weight:500}
a:hover{text-decoration:underline}
.row{display:flex;gap:10px;margin-top:24px}
.button,button{flex:1 1 auto;display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:8px 16px;border-radius:8px;font-family:inherit;font-size:14px;font-weight:600;line-height:1.25;text-align:center;text-decoration:none;cursor:pointer;border:0}
.button:hover,button:hover{text-decoration:none}
.primary,button{background:#0d1311;color:#fff}
.primary:hover,button:hover{background:#2a3430}
.secondary{background:#fff;color:#0d1311;box-shadow:inset 0 0 0 1px #d3d8d5}
.secondary:hover{background:#f4f5f4}
.button:focus-visible,button:focus-visible,a:focus-visible{outline:none;box-shadow:0 0 0 2px #fff,0 0 0 4px #0b6b4b}
.link{display:inline;flex:none;height:auto;padding:0;background:none;color:#0b6b4b;font-size:inherit;font-weight:500;line-height:inherit}
.link:hover{background:none;text-decoration:underline}
.who{font-size:13px;color:#5f6a65;margin:0 0 12px;overflow-wrap:anywhere}
.small{font-size:13px;color:#5f6a65;margin-top:20px;margin-bottom:0}
.spinner{width:16px;height:16px;border:2px solid #d3d8d5;border-top-color:#0d1311;border-radius:50%;display:inline-block;vertical-align:-3px;margin-right:8px;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.spinner{animation:none}}
@media (max-width:480px){main{padding:24px 20px}.row{flex-direction:column-reverse}.row .button,.row button{flex:none;width:100%}}`;

/** @param {{ title: string, body: string, head?: string }} input */
export function plainPageHtml({ title, body, head = "" }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="icon" href="/favicon.svg" type="image/svg+xml">${head}<title>${escapeHtml(title)} · SEO Fix Kit</title><style>${STYLE}</style></head><body><main><div class="brand">${ICON}<span>SEO Fix Kit</span></div>${body}</main></body></html>`;
}
