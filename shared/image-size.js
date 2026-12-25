/** @param {Uint8Array | ArrayBuffer | ArrayLike<number> | null | undefined} bytes the image file's first bytes */
export function imageDimensions(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  /** @param {number} index */
  const at = (index) => view[index] ?? 0;
  /** @param {number} index */
  const be16 = (index) => (at(index) << 8) | at(index + 1);
  /** @param {number} index */
  const le16 = (index) => at(index) | (at(index + 1) << 8);
  /** @param {number} index */
  const be32 = (index) => ((at(index) << 24) >>> 0) + (at(index + 1) << 16) + (at(index + 2) << 8) + at(index + 3);
  /** @param {number} index */
  const le24 = (index) => at(index) | (at(index + 1) << 8) | (at(index + 2) << 16);
  /** @param {number} start
   * @param {number} length */
  const ascii = (start, length) => String.fromCharCode(...view.subarray(start, start + length));
  if (view.length >= 24 && at(0) === 0x89 && ascii(1, 3) === "PNG" && ascii(12, 4) === "IHDR")
    return { format: "png", width: be32(16), height: be32(20) };
  if (view.length >= 10 && /^GIF8[79]a$/.test(ascii(0, 6))) return { format: "gif", width: le16(6), height: le16(8) };
  if (view.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const chunk = ascii(12, 4);
    if (chunk === "VP8X") return { format: "webp", width: le24(24) + 1, height: le24(27) + 1 };
    if (chunk === "VP8 ") return { format: "webp", width: le16(26) & 0x3fff, height: le16(28) & 0x3fff };
    if (chunk === "VP8L") {
      const bits = at(21) | (at(22) << 8) | (at(23) << 16) | (at(24) << 24);
      return { format: "webp", width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
  }
  if (view.length >= 22 && at(0) === 0 && at(1) === 0 && (at(2) === 1 || at(2) === 2) && at(3) === 0) {
    const count = le16(4);
    let best = null;
    for (let entry = 0; entry < count && 6 + entry * 16 + 1 < view.length; entry += 1) {
      const width = at(6 + entry * 16) || 256;
      const height = at(7 + entry * 16) || 256;
      if (!best || width * height > best.width * best.height) best = { format: "ico", width, height };
    }
    if (best) return best;
  }
  if (view.length >= 4 && at(0) === 0xff && at(1) === 0xd8) {
    let index = 2;
    while (index + 9 < view.length) {
      if (at(index) !== 0xff) {
        index += 1;
        continue;
      }
      const marker = at(index + 1);
      if (marker === 0xff) {
        index += 1;
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        index += 2;
        continue;
      }
      const length = be16(index + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { format: "jpeg", width: be16(index + 7), height: be16(index + 5) };
      if (length < 2) break;
      index += 2 + length;
    }
  }
  return null;
}

/** @param {string} svg an SVG document's text
 * @returns {{ format: "svg", width: number, height: number } | null} its viewBox size, else its width and height
 *   attributes in plain numbers or px; null when neither says
 */
export function svgDimensions(svg = "") {
  const tag = String(svg).match(/<svg\b[^>]*>/i)?.[0] || "";
  if (!tag) return null;
  const view = tag.match(/\bviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if (view) return { format: "svg", width: Number(view[1]), height: Number(view[2]) };
  /** @param {string} name */
  const size = (name) => Number(tag.match(new RegExp(`\\b${name}\\s*=\\s*["']\\s*([\\d.]+)(?:px)?\\s*["']`, "i"))?.[1]);
  const width = size("width");
  const height = size("height");
  return width > 0 && height > 0 ? { format: "svg", width, height } : null;
}
