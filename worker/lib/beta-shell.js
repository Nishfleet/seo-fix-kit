import { escapeHtml } from "../../shared/html.js";
import { nonceContentSecurityPolicy, SCRIPT_NONCE_PLACEHOLDER } from "./http.js";
import { NEW_LOOK_ON } from "../../shared/new-look-switch.js";

const SESSION_COOKIES = /(?:^|;\s*)(?:sfk_beta_session|__Host-sfk_session)=[^;]/;
export const SUMMARY_ELEMENT_ID = "sfk-account-summary";

function isAccountPage(request) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!(path === "/beta" || path.startsWith("/beta/")) || path.startsWith("/beta/admin")) return false;
  return !path.startsWith("/beta/brief/") && !url.searchParams.has("access");
}

const hasSessionCookie = (request) => SESSION_COOKIES.test(request.headers.get("cookie") || "");

export function wantsInlineSummary(request) {
  return isAccountPage(request) && hasSessionCookie(request);
}

export function isSignedOutShell(request) {
  return isAccountPage(request) && !hasSessionCookie(request);
}

const LOOK_COOKIE = /(?:^|;\s*)sfk_look=new(?:;|$)/;

/** @description Whether to send the page with the sign-in form already drawn (see server/prerender.mjs): a signed-out visit to plain /beta in the current look. A query string, a pending app connection or the new-look preview can change the form, so those get the empty shell and the app draws it. */
export function wantsDrawnSignIn(request, connectingApp, on = NEW_LOOK_ON) {
  const url = new URL(request.url);
  return (
    !on &&
    url.pathname === "/beta" &&
    !url.search &&
    connectingApp === null &&
    isSignedOutShell(request) &&
    !LOOK_COOKIE.test(request.headers.get("cookie") || "")
  );
}

export const withSignedOutMark = (html) => html.replace(/<html\b/, '<html data-session="none"');

function compactJson(text) {
  try {
    return JSON.stringify(JSON.parse(String(text)));
  } catch {
    return "null";
  }
}

/** @returns {string} JSON that is safe inside a script element. */
export const scriptSafeJson = (text) =>
  String(text)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

/** @param {string} html @param {string} app the registered app's name, read server-side from the pending sign-in cookie and set as `data-connect` on <html>, so the connect page's first paint already names it. @returns {string} */
export const withPendingConnect = (html, app) =>
  html.replace(/<html\b/, () => `<html data-connect="${escapeHtml(String(app || ""))}"`);

export const STREAMED_PAGES = new WeakSet();

/** @param {Response} shell @param {Promise<{ status: number, text: string } | null>} summary @returns {Promise<Response>} the page with the account summary streamed in before </body>. The app's module script is made async so it starts (and shows the saved copy) while the summary is still on its way; a small script after the summary hands it to the request the page started early. `rewrite` runs on the shell before
 * streaming, and the page is listed in STREAMED_PAGES so the live-copy middleware doesn't read the whole body and undo the stream. */
export async function shellWithSummary(shell, summary, { rewrite = (html) => html } = {}) {
  const headers = new Headers(shell.headers);
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  headers.set(
    "content-security-policy",
    nonceContentSecurityPolicy(headers.get("content-security-policy") || "", nonce)
  );
  headers.set("cache-control", "private, no-store");
  headers.set("vary", "cookie");
  headers.delete("content-length");
  const html = rewrite((await shell.text()).replaceAll(SCRIPT_NONCE_PLACEHOLDER, `nonce="${nonce}"`));
  const cut = html.lastIndexOf("</body>");
  if (cut < 0) return new Response(html, { status: shell.status, headers });
  const head = html
    .slice(0, cut)
    .replace(/<html\b/, '<html data-summary="inline"')
    .replace(/<script type="module"(?![^>]*\basync\b)/, '<script type="module" async');
  const tail = html.slice(cut);
  const encoder = new TextEncoder();
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  writer.write(encoder.encode(head)).catch(() => null);
  summary
    .catch(() => null)
    .then((result) => {
      const status = Number(result?.status || 0);
      const json = `{"status":${status},"body":${status === 200 ? compactJson(result?.text) : "null"}}`;
      return writer.write(
        encoder.encode(
          `<script type="application/json" id="${SUMMARY_ELEMENT_ID}">${scriptSafeJson(json)}</script><script nonce="${nonce}">window.__sfkSummaryLanded&&window.__sfkSummaryLanded()</script>${tail}`
        )
      );
    })
    .catch(() => null)
    .finally(() => writer.close().catch(() => null));
  const page = new Response(readable, { status: shell.status, statusText: shell.statusText, headers });
  STREAMED_PAGES.add(page);
  return page;
}
