export const MAX_ALLOWLIST_ENTRIES = 50;

/** @param {string} text @returns {bigint | null} */
function parseIpv4(text) {
  const parts = String(text).split(".");
  if (parts.length !== 4) return null;
  let value = 0n;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part) || Number(part) > 255 || (part.length > 1 && part.startsWith("0"))) return null;
    value = (value << 8n) | BigInt(part);
  }
  return value;
}

/** @param {string} text @returns {bigint | null} */
function parseIpv6(text) {
  let input = String(text).toLowerCase();
  if (input.includes("%")) return null;
  const lastColon = input.lastIndexOf(":");
  if (input.slice(lastColon + 1).includes(".")) {
    const v4 = parseIpv4(input.slice(lastColon + 1));
    if (v4 === null) return null;
    input = `${input.slice(0, lastColon + 1)}${(v4 >> 16n).toString(16)}:${(v4 & 0xffffn).toString(16)}`;
  }
  const halves = input.split("::");
  if (halves.length > 2) return null;
  /** @param {string | undefined} part */
  const split = (part) => (part ? part.split(":") : []);
  const head = split(halves[0]);
  const rest = halves.length === 2 ? split(halves[1]) : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  let value = 0n;
  for (const group of [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest]) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    value = (value << 16n) | BigInt(parseInt(group, 16));
  }
  return value;
}

const MAPPED_V4_PREFIX = 0xffffn << 32n;

/** @typedef {{ version: 4 | 6, value: bigint }} ParsedIp */
/** @typedef {{ error: string }} CidrError */
/** @typedef {{ version: 4 | 6, prefix: number, network: bigint, cidr: string, error?: undefined }} CidrRange */

/** @param {unknown} text @returns {ParsedIp | null} */
export function parseIp(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  const v4 = parseIpv4(raw);
  if (v4 !== null) return { version: 4, value: v4 };
  const v6 = raw.includes(":") ? parseIpv6(raw) : null;
  if (v6 === null) return null;
  if (v6 >> 32n === 0xffffn) return { version: 4, value: v6 - MAPPED_V4_PREFIX };
  return { version: 6, value: v6 };
}

/** @param {ParsedIp} ip */
function formatIp({ version, value }) {
  if (version === 4) return [24n, 16n, 8n, 0n].map((shift) => String((value >> shift) & 255n)).join(".");
  const groups = Array.from({ length: 8 }, (_, i) => ((value >> BigInt(112 - i * 16)) & 0xffffn).toString(16));
  let best = { start: -1, length: 0 };
  for (let i = 0; i < 8;) {
    if (groups[i] !== "0") {
      i += 1;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === "0") j += 1;
    if (j - i > best.length && j - i > 1) best = { start: i, length: j - i };
    i = j;
  }
  if (best.start < 0) return groups.join(":");
  return `${groups.slice(0, best.start).join(":")}::${groups.slice(best.start + best.length).join(":")}`;
}

/** @param {unknown} entry @returns {CidrRange | CidrError} */
export function parseCidr(entry) {
  const text = String(entry || "").trim();
  const [address, prefixText, extra] = text.split("/");
  if (extra !== undefined) return { error: `"${text}" isn't an IP address or range.` };
  const ip = parseIp(address);
  if (!ip) return { error: `"${text}" isn't an IP address or range.` };
  const bits = ip.version === 4 ? 32 : 128;
  if (prefixText !== undefined && !/^\d{1,3}$/.test(prefixText))
    return { error: `"${text}" has an invalid range size.` };

  let prefix = prefixText === undefined ? bits : Number(prefixText);
  if (ip.version === 4 && address.includes(":") && prefixText !== undefined) prefix -= 96;
  if (prefix < 0 || prefix > bits) return { error: `"${text}" has an invalid range size.` };
  const hostBits = BigInt(bits - prefix);
  const network = (ip.value >> hostBits) << hostBits;
  /** @type {ParsedIp} */
  const base = { version: ip.version, value: network };
  return {
    version: ip.version,
    prefix,
    network,
    cidr: prefix === bits ? formatIp(base) : `${formatIp(base)}/${prefix}`
  };
}

/** @param {unknown} input @returns {{ cidrs: string[], errors: string[] }} */
export function normalizeAllowlist(input) {
  const lines = (Array.isArray(input) ? input : String(input || "").split(/[\n,]/))
    .map((line) => String(line).split("#")[0].trim())
    .filter(Boolean);
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const cidrs = [];
  for (const line of lines) {
    const parsed = parseCidr(line);
    if ("error" in parsed && parsed.error) errors.push(parsed.error);
    else if ("cidr" in parsed && !cidrs.includes(parsed.cidr)) cidrs.push(parsed.cidr);
  }
  if (cidrs.length > MAX_ALLOWLIST_ENTRIES) errors.push(`Add up to ${MAX_ALLOWLIST_ENTRIES} ranges.`);
  return { cidrs, errors };
}

/** @param {unknown} address @param {string[]} [cidrs] */
export function ipAllowed(address, cidrs = []) {
  if (!cidrs.length) return true;
  const ip = parseIp(address);
  if (!ip) return false;
  return cidrs.some((entry) => {
    const range = parseCidr(entry);
    if ("error" in range && range.error) return false;
    if (!("network" in range) || range.version !== ip.version) return false;
    const hostBits = BigInt((ip.version === 4 ? 32 : 128) - range.prefix);
    return (ip.value >> hostBits) << hostBits === range.network;
  });
}
