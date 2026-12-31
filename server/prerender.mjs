import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DIST = new URL("../.cloudflare/output/v1/workers/default/assets/", import.meta.url);
const EMPTY_ROOT = '<div id="root"></div>';

export const SIGN_IN_PAGE = "beta-signin.html";

/** @description Hold back a form sent before the app has started, so pressing Enter or the button in the prerendered sign-in form doesn't reload the page, and note it so the app sends it once it has replaced the form. A press on one of the form's other buttons, such as "Have a code?", is noted by its label so the app presses it again once it has taken over. */
const HOLD_EARLY_SUBMIT =
  '<script nonce="__SFK_NONCE__">document.addEventListener("submit",function(e){if(e.target.closest("[data-prerendered]")){e.preventDefault();window.__sfkHeldSubmit=true}},true);document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-prerendered] button[type=button]");if(b)window.__sfkHeldClick=b.textContent.trim()},true)</script>';

/** @param {string} template the built index.html, before the homepage fills its #root
 * @param {string} html the sign-in form's markup
 * @param {string[]} styles the workspace stylesheets, linked so the form paints styled
 * @param {{ newLook?: boolean }} [options] with the new look switched on, the page is marked so the new look's styles
 *   apply to the drawn form before the app starts
 * @returns {string} the signed-out /beta page */
export function signInPage(template, html, styles = [], { newLook = false } = {}) {
  const links = styles.map((href) => `<link rel="stylesheet" crossorigin href="${href}">`).join("");
  return template
    .replace('<html lang="en">', newLook ? '<html lang="en" data-look="new">' : '<html lang="en">')
    .replace("</head>", `${links}${HOLD_EARLY_SUBMIT}</head>`)
    .replace(EMPTY_ROOT, `<div id="root"><div data-prerendered="signin">${html}</div></div>`);
}

/** @param {string} template the built index.html, before the homepage fills its #root
 * @param {string} html the homepage's markup
 * @param {{ newLook?: boolean, homeStyles?: string[] }} [options] with the new look switched on, the new home's
 *   stylesheets are linked so it paints styled before its code arrives, and the page is marked as the new home
 * @returns {string} the page the worker sends for / */
export function homePage(template, html, { newLook = false, homeStyles = [] } = {}) {
  const links = newLook ? homeStyles.map((href) => `<link rel="stylesheet" crossorigin href="${href}">`).join("") : "";
  return template
    .replace(
      '<html lang="en">',
      `<html lang="en" data-theme="light"${newLook ? ' data-home="new" data-look="new"' : ""}>`
    )
    .replace("</head>", `${links}</head>`)
    .replace("<body>", html.includes('class="site-header"') ? "<body data-site-header>" : "<body>")
    .replace(EMPTY_ROOT, `<div id="root">${html}</div>`);
}

export async function prerender({ dist = DIST, workspaceStyles = [], homeStyles = [], newLook = NEW_LOOK_ON } = {}) {
  const indexFile = new URL("index.html", dist);
  const template = fs.readFileSync(indexFile, "utf8");
  if (!template.includes(EMPTY_ROOT)) throw new Error("index.html has no empty #root to fill");

  const vite = await createServer({
    root: ROOT,
    configFile: false,
    plugins: [react()],
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false }
  });
  try {
    const { renderHome, renderSignIn } = await vite.ssrLoadModule("/src/entry-server.jsx");
    const html = await renderHome();
    fs.writeFileSync(new URL("beta-shell.html", dist), template);
    fs.writeFileSync(new URL(SIGN_IN_PAGE, dist), signInPage(template, renderSignIn(), workspaceStyles, { newLook }));
    fs.writeFileSync(indexFile, homePage(template, html, { newLook, homeStyles }));
    return html;
  } finally {
    await vite.close();
  }
}
