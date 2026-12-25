const BASE = 36;

/** @param {number} delta @param {number} points @param {boolean} first @returns {number} */
function adapt(delta, points, first) {
  let value = first ? Math.floor(delta / 700) : delta >> 1;
  value += Math.floor(value / points);
  let k = 0;
  while (value > 455) {
    value = Math.floor(value / 35);
    k += BASE;
  }
  return k + Math.floor((36 * value) / (value + 38));
}

/** @param {number} code @returns {number} */
function digit(code) {
  if (code >= 48 && code < 58) return code - 22;
  if (code >= 65 && code < 91) return code - 65;
  if (code >= 97 && code < 123) return code - 97;
  return BASE;
}

/** @param {unknown} label @returns {string} */
export function decodePunycodeLabel(label) {
  const text = String(label || "");
  if (!/^xn--/i.test(text)) return text;
  const input = text.slice(4);
  const cut = input.lastIndexOf("-");
  const output = cut > 0 ? [...input.slice(0, cut)].map((char) => /** @type {number} */ (char.codePointAt(0))) : [];
  let n = 128;
  let i = 0;
  let bias = 72;
  let first = true;
  for (let index = cut > 0 ? cut + 1 : 0; index < input.length;) {
    const oldI = i;
    for (let w = 1, k = BASE; ; k += BASE) {
      if (index >= input.length) return text;
      const value = digit(input.charCodeAt(index++));
      if (value >= BASE) return text;
      i += value * w;
      const t = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias;
      if (value < t) break;
      w *= BASE - t;
    }
    bias = adapt(i - oldI, output.length + 1, first);
    first = false;
    n += Math.floor(i / (output.length + 1));
    i %= output.length + 1;
    output.splice(i++, 0, n);
  }
  try {
    return String.fromCodePoint(...output);
  } catch {
    return text;
  }
}
