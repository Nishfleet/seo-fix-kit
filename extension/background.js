/* global chrome */
import { APP_ORIGIN, CLIENT_NAME, authorizeUrl, challengeFor, codeFromRedirect, randomVerifier } from "./account.js";

async function postJson(path, payload, form = false) {
  const response = await fetch(`${APP_ORIGIN}${path}`, {
    method: "POST",
    headers: { "content-type": form ? "application/x-www-form-urlencoded" : "application/json" },
    body: form ? new URLSearchParams(payload).toString() : JSON.stringify(payload)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error_description || data.error || "SEO Fix Kit didn't answer. Try again.");
  return data;
}

async function clientFor(redirectUri) {
  const saved = await chrome.storage.local.get(["clientId", "clientRedirect"]);
  if (saved.clientId && saved.clientRedirect === redirectUri) return saved.clientId;
  const client = await postJson("/oauth/register", { client_name: CLIENT_NAME, redirect_uris: [redirectUri] });
  await chrome.storage.local.set({ clientId: client.client_id, clientRedirect: redirectUri });
  return client.client_id;
}

async function connect() {
  const redirectUri = chrome.identity.getRedirectURL("connected");
  const clientId = await clientFor(redirectUri);
  const verifier = randomVerifier();
  const state = randomVerifier().slice(0, 24);
  const redirected = await chrome.identity.launchWebAuthFlow({
    url: authorizeUrl({ clientId, redirectUri, state, challenge: await challengeFor(verifier) }),
    interactive: true
  });
  const code = codeFromRedirect(redirected, state);
  const token = await postJson(
    "/oauth/token",
    { grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: redirectUri },
    true
  );
  await chrome.storage.local.set({ token: token.access_token });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || message?.type !== "connect") return false;
  connect().then(
    () => sendResponse({ ok: true }),
    (error) => sendResponse({ ok: false, error: error?.message || "Sign-in didn't finish." })
  );
  return true;
});
