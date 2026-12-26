/** @typedef {{ import: SubtleCryptoImportKeyAlgorithm, verify: SubtleCryptoSignAlgorithm, der: boolean }} AlgorithmSpec */
/** @typedef {{ rpIdHash: Uint8Array, flags: number, signCount: number, credentialId: Uint8Array | null }} AuthenticatorData */
/** @typedef {{ type?: unknown, challenge?: unknown, origin?: unknown, crossOrigin?: unknown }} ClientData The parsed clientDataJSON */
/** @typedef {{ id?: unknown, rawId?: unknown, clientDataJSON?: unknown, authenticatorData?: unknown, publicKey?: unknown, publicKeyAlgorithm?: unknown, transports?: unknown, signature?: unknown }} PasskeyBody What the browser sent */
/** @typedef {{ public_key: string, algorithm: number, sign_count: number | null }} StoredCredential A passkeys row's key columns */

/** @type {Record<string, AlgorithmSpec>} COSE algorithm number to Web Crypto parameters */
const ALGORITHMS = {
  "-7": { import: { name: "ECDSA", namedCurve: "P-256" }, verify: { name: "ECDSA", hash: "SHA-256" }, der: true },
  "-8": { import: { name: "Ed25519" }, verify: { name: "Ed25519" }, der: false },
  "-257": {
    import: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    verify: { name: "RSASSA-PKCS1-v1_5" },
    der: false
  }
};

const FLAG_USER_PRESENT = 0x01;
const FLAG_ATTESTED_DATA = 0x40;
const CHALLENGE_BYTES = 32;
const MAX_FIELD = 16_384;

class PasskeyError extends Error {}

/** @type {(message: string) => never} */
const fail = (message) => {
  throw new PasskeyError(message);
};

/** @param {Uint8Array} bytes */
function bytesToB64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** @param {unknown} value @param {string} [field] */
function b64urlToBytes(value, field = "value") {
  const text = String(value ?? "");
  if (!text || text.length > MAX_FIELD || !/^[A-Za-z0-9_-]+$/.test(text)) fail(`The passkey ${field} is not valid.`);
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4);
  try {
    return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
  } catch {
    return fail(`The passkey ${field} is not valid.`);
  }
}

/** @param {Uint8Array} bytes */
const sha256 = async (bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));

/** @param {Uint8Array} a @param {Uint8Array} b */
const sameBytes = (a, b) => a.length === b.length && a.every((byte, index) => byte === b[index]);

function newChallenge() {
  return bytesToB64url(crypto.getRandomValues(new Uint8Array(CHALLENGE_BYTES)));
}

/** @param {Uint8Array} bytes @returns {AuthenticatorData} */
function parseAuthenticatorData(bytes) {
  if (bytes.length < 37) fail("The passkey response is too short.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const flags = bytes[32];
  /** @type {AuthenticatorData} */
  const parsed = { rpIdHash: bytes.slice(0, 32), flags, signCount: view.getUint32(33), credentialId: null };
  if (flags & FLAG_ATTESTED_DATA) {
    if (bytes.length < 55) fail("The passkey response is too short.");
    const length = view.getUint16(53);
    if (bytes.length < 55 + length) fail("The passkey response is too short.");
    parsed.credentialId = bytes.slice(55, 55 + length);
  }
  return parsed;
}

/** @param {Uint8Array} bytes @returns {ClientData} */
function parseClientData(bytes) {
  try {
    const data = JSON.parse(new TextDecoder().decode(bytes));
    return data && typeof data === "object" ? data : fail("The passkey response is not valid.");
  } catch (error) {
    if (error instanceof PasskeyError) throw error;
    return fail("The passkey response is not valid.");
  }
}

/** @param {ClientData} clientData @param {{ type: string, challenge: string, origin: string }} expected */
function checkClientData(clientData, { type, challenge, origin }) {
  if (clientData.type !== type) fail("The passkey response is for a different step.");
  if (clientData.challenge !== challenge) fail("This passkey request expired. Try again.");
  if (clientData.origin !== origin) fail("This passkey was made for a different site.");
  if (clientData.crossOrigin === true) fail("Passkeys can't be used from an embedded page.");
}

/** @param {AuthenticatorData} authData @param {string} rpId */
async function checkAuthenticatorData(authData, rpId) {
  if (!sameBytes(authData.rpIdHash, await sha256(new TextEncoder().encode(rpId)))) {
    fail("This passkey was made for a different site.");
  }
  if (!(authData.flags & FLAG_USER_PRESENT)) fail("Touch or unlock your passkey to continue.");
}

/** @param {Uint8Array} der */
function derToRawEcdsa(der) {
  const fieldLength = 32;
  let offset = 0;
  /** @param {number} tag */
  const read = (tag) => {
    if (der[offset] !== tag) fail("The passkey signature is not valid.");
    let length = der[offset + 1];
    offset += 2;
    if (length & 0x80) {
      const count = length & 0x7f;
      length = 0;
      for (let index = 0; index < count; index += 1) length = (length << 8) | der[offset + index];
      offset += count;
    }
    const start = offset;
    offset += length;
    if (offset > der.length) fail("The passkey signature is not valid.");
    return der.slice(start, offset);
  };
  const sequence = read(0x30);
  der = sequence;
  offset = 0;
  const parts = [read(0x02), read(0x02)].map((integer) => {
    let start = 0;
    while (start < integer.length - 1 && integer[start] === 0) start += 1;
    const trimmed = integer.slice(start);
    if (trimmed.length > fieldLength) fail("The passkey signature is not valid.");
    const padded = new Uint8Array(fieldLength);
    padded.set(trimmed, fieldLength - trimmed.length);
    return padded;
  });
  const raw = new Uint8Array(fieldLength * 2);
  raw.set(parts[0], 0);
  raw.set(parts[1], fieldLength);
  return raw;
}

/** @param {Uint8Array} spki @param {unknown} algorithm */
async function importPublicKey(spki, algorithm) {
  const spec = ALGORITHMS[String(algorithm)];
  if (!spec) fail("This kind of passkey isn't supported yet. Try another device.");
  try {
    return await crypto.subtle.importKey("spki", spki, spec.import, false, ["verify"]);
  } catch {
    return fail("The passkey's public key is not valid.");
  }
}

/** @param {{ body: PasskeyBody, challenge: string, origin: string, rpId: string }} registration */
async function verifyRegistration({ body, challenge, origin, rpId }) {
  const rawId = b64urlToBytes(body?.rawId || body?.id, "id");
  const clientDataBytes = b64urlToBytes(body?.clientDataJSON, "response");
  const authBytes = b64urlToBytes(body?.authenticatorData, "response");
  const publicKey = b64urlToBytes(body?.publicKey, "public key");
  const algorithm = Number(body?.publicKeyAlgorithm);
  checkClientData(parseClientData(clientDataBytes), { type: "webauthn.create", challenge, origin });
  const authData = parseAuthenticatorData(authBytes);
  await checkAuthenticatorData(authData, rpId);
  if (!authData.credentialId || !sameBytes(authData.credentialId, rawId)) fail("The passkey response is not valid.");
  await importPublicKey(publicKey, algorithm);
  const transports = Array.isArray(body?.transports)
    ? body.transports.filter((/** @type {unknown} */ item) => /^[a-z-]{2,20}$/.test(String(item))).slice(0, 6)
    : [];
  return {
    credentialId: bytesToB64url(rawId),
    publicKey: bytesToB64url(publicKey),
    algorithm,
    signCount: authData.signCount,
    transports
  };
}

/** @param {{ body: PasskeyBody, credential: StoredCredential, challenge: string, origin: string, rpId: string }} assertion */
async function verifyAssertion({ body, credential, challenge, origin, rpId }) {
  const clientDataBytes = b64urlToBytes(body?.clientDataJSON, "response");
  const authBytes = b64urlToBytes(body?.authenticatorData, "response");
  const signature = b64urlToBytes(body?.signature, "signature");
  checkClientData(parseClientData(clientDataBytes), { type: "webauthn.get", challenge, origin });
  const authData = parseAuthenticatorData(authBytes);
  await checkAuthenticatorData(authData, rpId);
  const spec = ALGORITHMS[String(credential.algorithm)];
  const key = await importPublicKey(b64urlToBytes(credential.public_key, "public key"), credential.algorithm);
  const signed = new Uint8Array(authBytes.length + 32);
  signed.set(authBytes, 0);
  signed.set(await sha256(clientDataBytes), authBytes.length);
  const valid = await crypto.subtle.verify(spec.verify, key, spec.der ? derToRawEcdsa(signature) : signature, signed);
  if (!valid) fail("That passkey didn't match. Try again or use an email link.");
  const stored = Number(credential.sign_count || 0);
  if (stored > 0 && authData.signCount > 0 && authData.signCount <= stored) {
    fail("This passkey may have been copied. Sign in with an email link and remove it.");
  }
  return { signCount: authData.signCount };
}

/** @param {PasskeyBody | null | undefined} body */
function clientChallenge(body) {
  try {
    const challenge = parseClientData(b64urlToBytes(body?.clientDataJSON, "response")).challenge;
    return typeof challenge === "string" && /^[A-Za-z0-9_-]{20,100}$/.test(challenge) ? challenge : "";
  } catch {
    return "";
  }
}

export {
  PasskeyError,
  b64urlToBytes,
  bytesToB64url,
  clientChallenge,
  derToRawEcdsa,
  newChallenge,
  parseAuthenticatorData,
  verifyAssertion,
  verifyRegistration
};
