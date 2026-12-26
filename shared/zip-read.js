/** @param {Uint8Array | null | undefined} bytes */
export const isZip = (bytes) =>
  bytes !== null &&
  bytes !== undefined &&
  bytes.length > 4 &&
  bytes[0] === 0x50 &&
  bytes[1] === 0x4b &&
  bytes[2] === 3 &&
  bytes[3] === 4;

/** @param {Uint8Array} data
 * @param {number} maxBytes */
async function inflateRaw(data, maxBytes) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  /** @type {Uint8Array[]} */
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error("too large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** @param {Uint8Array} bytes
 * @param {{ maxBytes?: number, maxEntries?: number }} [options] */
export async function readZipEntries(bytes, { maxBytes = 20_000_000, maxEntries = 200 } = {}) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let index = bytes.length - 22; index >= Math.max(0, bytes.length - 65_557); index -= 1) {
    if (view.getUint32(index, true) === 0x06054b50) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip file");
  const count = Math.min(view.getUint16(eocd + 10, true), maxEntries);
  let at = view.getUint32(eocd + 16, true);
  const entries = new Map();
  let total = 0;
  const decoder = new TextDecoder();
  for (let index = 0; index < count; index += 1) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw new Error("damaged zip");
    const method = view.getUint16(at + 10, true);
    const compressedSize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith("/")) continue;
    if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) throw new Error("damaged zip");
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (total + size > maxBytes || start + compressedSize > bytes.length) throw new Error("too large");
    const data = bytes.subarray(start, start + compressedSize);
    const content = method === 0 ? data : method === 8 ? await inflateRaw(data, maxBytes - total) : null;
    if (!content) continue;
    total += content.byteLength;
    entries.set(name, content);
  }
  return entries;
}

/** @type {Record<string, string>} */
const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** @param {unknown} text */
const unescapeXml = (text) =>
  String(text).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, code) =>
    code[0] === "#"
      ? String.fromCodePoint(code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1)))
      : XML_ENTITIES[code.toLowerCase()] || match
  );

/** @param {unknown} xml */
const textRuns = (xml) =>
  [...String(xml).matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((match) => unescapeXml(match[1])).join("");

/** @param {unknown} ref */
function columnIndex(ref) {
  const letters = String(ref || "").match(/^[A-Z]+/)?.[0] || "";
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

/** @param {Uint8Array} bytes
 * @param {{ maxRows?: number }} [options] */
export async function xlsxSheets(bytes, { maxRows = 20_000 } = {}) {
  const entries = await readZipEntries(bytes);
  /** @param {string} name */
  const read = (name) => (entries.has(name) ? new TextDecoder().decode(entries.get(name)) : "");
  const shared = [...read("xl/sharedStrings.xml").matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((match) =>
    textRuns(match[1])
  );
  const rels = new Map(
    [...read("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)].map((match) => [
      match[0].match(/\bId="([^"]+)"/)?.[1],
      match[0].match(/\bTarget="([^"]+)"/)?.[1]
    ])
  );
  const sheets = [];
  for (const match of read("xl/workbook.xml").matchAll(/<sheet\b[^>]*>/g)) {
    const name = unescapeXml(match[0].match(/\bname="([^"]*)"/)?.[1] || "");
    const target = rels.get(match[0].match(/\br:id="([^"]+)"/)?.[1]) || "";
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
    const xml = read(path);
    const rows = [];
    for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      if (rows.length >= maxRows) break;
      /** @type {string[]} */
      const cells = [];
      for (const cell of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cell[1];
        const body = cell[2] || "";
        const type = attrs.match(/\bt="([^"]+)"/)?.[1] || "";
        const at = columnIndex(attrs.match(/\br="([A-Z]+\d+)"/)?.[1]);
        const raw = body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? "";
        const value =
          type === "s" ? shared[Number(raw)] || "" : type === "inlineStr" ? textRuns(body) : unescapeXml(raw);
        cells[at >= 0 ? at : cells.length] = value;
      }
      rows.push(Array.from(cells, (value) => value ?? ""));
    }
    sheets.push({ name, rows });
  }
  return sheets;
}
