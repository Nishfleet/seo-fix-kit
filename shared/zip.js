const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** @param {Uint8Array} bytes */
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** @param {Date} date */
function dosDateTime(date) {
  const time = (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | Math.floor(date.getUTCSeconds() / 2);
  const day = ((date.getUTCFullYear() - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate();
  return { time, day };
}

/** @description The most entries a ZIP without ZIP64 can list, since its end record counts them in 16 bits. */
export const ZIP_MAX_ENTRIES = 0xffff;

/** @description The largest entry or archive a ZIP without ZIP64 can describe, since its sizes and offsets are 32 bits. */
export const ZIP_MAX_BYTES = 0xffffffff;

/** @description Throws before any bytes are written when the entries would not fit a ZIP without ZIP64, so the
 * writer never produces a file whose counts, sizes or offsets have wrapped. Each entry gives its encoded name and data
 * sizes.
 * @param {{ nameBytes: number, dataBytes: number }[]} entries */
export function assertZipFits(entries) {
  if (entries.length > ZIP_MAX_ENTRIES) {
    throw new RangeError(`A ZIP can hold at most ${ZIP_MAX_ENTRIES} files; this one has ${entries.length}.`);
  }
  let archiveBytes = 22;
  for (const { nameBytes, dataBytes } of entries) {
    if (nameBytes > 0xffff) throw new RangeError(`A ZIP file name can be at most 65535 bytes; one is ${nameBytes}.`);
    if (dataBytes > ZIP_MAX_BYTES) {
      throw new RangeError(`A ZIP entry can be at most 4 GB without ZIP64; one is ${dataBytes} bytes.`);
    }
    archiveBytes += 30 + 46 + 2 * nameBytes + dataBytes;
  }
  if (archiveBytes > ZIP_MAX_BYTES) {
    throw new RangeError(`A ZIP can be at most 4 GB without ZIP64; this one would be ${archiveBytes} bytes.`);
  }
}

/** @param {{ path: string, content: string | Uint8Array }[]} [files] @param {Date} [date] */
export function zipFiles(files = [], date = new Date()) {
  const encoder = new TextEncoder();
  const { time, day } = dosDateTime(date);
  const locals = [];
  const centrals = [];
  let offset = 0;
  const encoded = files.map((file) => ({
    name: encoder.encode(file.path),
    data: typeof file.content === "string" ? encoder.encode(file.content) : file.content
  }));
  assertZipFits(encoded.map(({ name, data }) => ({ nameBytes: name.length, dataBytes: data.length })));
  for (const { name, data } of encoded) {
    const crc = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, day, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, day, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    locals.push(local, data);
    centrals.push(central);
    offset += local.length + data.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, end];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let position = 0;
  for (const part of parts) {
    out.set(part, position);
    position += part.length;
  }
  return out;
}
