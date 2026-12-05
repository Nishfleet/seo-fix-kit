import { apiFetch } from "../api.js";

const toBytes = (value) =>
  Uint8Array.from(
    atob(
      value
        .replace(/-/g, "+")
        .replace(/_/g, "/")
        .padEnd(Math.ceil(value.length / 4) * 4, "=")
    ),
    (c) => c.charCodeAt(0)
  );

const toB64url = (buffer) => {
  let binary = "";
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

function cancelled(error) {
  return error?.name === "NotAllowedError" || error?.name === "AbortError";
}

function friendlyError(error, fallback) {
  if (cancelled(error)) return new Error("Passkey cancelled. Try again when you're ready.");
  if (error?.name === "InvalidStateError") return new Error("This device already has a passkey for your account.");
  return error instanceof Error && error.message ? error : new Error(fallback);
}

export async function addPasskey(name = "") {
  try {
    const { options } = await apiFetch("/api/passkeys/register/options", {
      method: "POST",
      body: {},
      fallbackError: "We couldn't start adding a passkey. Try again."
    });
    const credential = /** @type {PublicKeyCredential} */ (
      await navigator.credentials.create({
        publicKey: {
          ...options,
          challenge: toBytes(options.challenge),
          user: { ...options.user, id: toBytes(options.user.id) },
          excludeCredentials: options.excludeCredentials.map((item) => ({ ...item, id: toBytes(item.id) }))
        }
      })
    );
    const response = /** @type {AuthenticatorAttestationResponse} */ (credential.response);
    const publicKey = response.getPublicKey?.();
    if (!publicKey) throw new Error("This browser can't save passkeys yet. Update it, or try another device.");
    return await apiFetch("/api/passkeys/register", {
      method: "POST",
      body: {
        id: credential.id,
        rawId: toB64url(credential.rawId),
        clientDataJSON: toB64url(response.clientDataJSON),
        authenticatorData: toB64url(response.getAuthenticatorData()),
        publicKey: toB64url(publicKey),
        publicKeyAlgorithm: response.getPublicKeyAlgorithm(),
        transports: response.getTransports?.() || [],
        name
      },
      fallbackError: "We couldn't save that passkey. Try again."
    });
  } catch (error) {
    throw friendlyError(error, "We couldn't save that passkey. Try again.");
  }
}

export async function signInWithPasskey() {
  try {
    const { options } = await apiFetch("/api/passkeys/login/options", {
      method: "POST",
      body: {},
      fallbackError: "We couldn't start passkey sign-in. Try again."
    });
    const credential = /** @type {PublicKeyCredential} */ (
      await navigator.credentials.get({ publicKey: { ...options, challenge: toBytes(options.challenge) } })
    );
    const response = /** @type {AuthenticatorAssertionResponse} */ (credential.response);
    return await apiFetch("/api/passkeys/login", {
      method: "POST",
      body: {
        id: toB64url(credential.rawId),
        clientDataJSON: toB64url(response.clientDataJSON),
        authenticatorData: toB64url(response.authenticatorData),
        signature: toB64url(response.signature)
      },
      fallbackError: "That passkey didn't work. Use an email link instead."
    });
  } catch (error) {
    throw friendlyError(error, "That passkey didn't work. Use an email link instead.");
  }
}
