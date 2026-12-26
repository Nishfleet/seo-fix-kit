import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import test from "node:test";
import fc from "fast-check";
import { adGroupsCsv, validAdGroups } from "../shared/ad-copy.js";
import { adCopyDraft } from "../shared/paid-ads.js";
import { redirectExport } from "../shared/redirect-export.js";
import { csvCell, tableCsv } from "../shared/table-csv.js";
import { csv } from "../shared/text.js";
import { sheetNames, xlsxWorkbook } from "../shared/xlsx.js";

function parseCsv(text) {
  const body = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index];
    if (quoted) {
      if (char === '"' && body[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && body[index + 1] === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

function sheetText(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true);
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const start = offset + 30 + nameLength + view.getUint16(offset + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
    const data = bytes.subarray(start, start + size);
    if (name === "xl/worksheets/sheet1.xml")
      return new TextDecoder().decode(method === 8 ? inflateRawSync(data) : data);
    offset = start + size;
  }
  throw new Error("no sheet");
}

const excelText = (value) => {
  const xml = sheetText(xlsxWorkbook([{ name: "a", rows: [[value]] }]));
  return (/<t xml:space="preserve">([\s\S]*?)<\/t>/.exec(xml)?.[1] || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/_x([0-9a-f]{4})_/gi, (match, hex) => String.fromCharCode(parseInt(hex, 16)));
};

const awkward = fc.string({
  unit: fc.constantFrom("=", "+", "-", "@", "＝", "＋", ",", '"', "\n", "\r", "\t", " ", "a", "é", "ש", "😀"),
  maxLength: 12
});

test("no CSV cell starts with a character a spreadsheet can read as a formula, including line feeds and full-width signs", () => {
  fc.assert(
    fc.property(fc.array(awkward, { minLength: 2, maxLength: 4 }), (row) => {
      for (const cell of parseCsv(tableCsv([row]))[0]) assert.doesNotMatch(cell, /^[=+\-@\t\r\n＝＋－＠]/);
    })
  );
  assert.equal(csvCell("\n=1+1"), '"\'\n=1+1"');
});

test("a bare carriage return never splits a row of a report feed", () => {
  fc.assert(
    fc.property(fc.array(awkward, { minLength: 2, maxLength: 4 }), (row) => {
      const rows = parseCsv(csv([row, ["end", "row"]]));
      assert.equal(rows.length, 2);
      assert.equal(rows[0].length, row.length);
    })
  );
});

test("Excel shows cell text exactly as typed, even text that looks like an OOXML escape", () => {
  const piece = fc.constantFrom("_", "x", "0", "4", "1", "F", "_x0041_", "_x005F_", "a", "ع");
  fc.assert(
    fc.property(fc.array(piece, { minLength: 1, maxLength: 12 }), (parts) => {
      assert.equal(excelText(parts.join("")), parts.join(""));
    })
  );
});

test("a long cell or sheet name is never cut through the middle of an emoji", () => {
  fc.assert(
    fc.property(fc.nat({ max: 3 }), (pad) => {
      const text = `${"a".repeat(pad)}${"😀".repeat(17_000)}`;
      assert.doesNotMatch(excelText(text), /\ufffd/);
      for (const name of sheetNames([text, text])) assert.ok(name.isWellFormed(), name);
    })
  );
});

test("a sheet name never starts or ends with an apostrophe", () => {
  fc.assert(
    fc.property(fc.string({ unit: fc.constantFrom("'", " ", "a", "/"), maxLength: 40 }), (raw) => {
      assert.doesNotMatch(sheetNames([raw])[0], /^'|'$/);
    })
  );
});

test("the Cloudflare bulk redirect file is rows only, with no header and no query string in a source", () => {
  const paths = fc.array(fc.constantFrom("/a", "/b?id=1", "/c,d", "/e"), { maxLength: 6 });
  fc.assert(
    fc.property(paths, (list) => {
      const rows = list.map((from) => ({
        from,
        to: "/new",
        fromUrl: `https://old.example${from}`,
        toUrl: "https://new.example/new"
      }));
      const parsed = parseCsv(redirectExport({ rows }, "cloudflare"));
      assert.deepEqual(
        parsed,
        list.filter((from) => !from.includes("?")).map((from) => [`https://old.example${from}`, rows[0].toUrl, "301"])
      );
    })
  );
});

const googleWidth = (text) => [...text].reduce((sum, char) => sum + (/[ぁ-ヿ一-鿿가-힣]/u.test(char) ? 2 : 1), 0);

test("Google Ads CSV headlines, descriptions and paths fit the limits when CJK characters count twice", () => {
  const asset = fc.string({ unit: fc.constantFrom("a", " ", "の", "広", "한"), minLength: 1, maxLength: 100 });
  fc.assert(
    fc.property(
      fc.array(asset, { minLength: 3, maxLength: 8 }),
      fc.array(asset, { minLength: 2, maxLength: 6 }),
      asset,
      (headlines, descriptions, path) => {
        const groups = validAdGroups({
          ad_groups: [{ name: "n", headlines, descriptions, path1: path, path2: path }]
        });
        const [head, row] = parseCsv(adGroupsCsv(groups, "https://a.example/"));
        if (!row) return;
        head.forEach((column, index) => {
          const limit = column.startsWith("Headline")
            ? 30
            : column.startsWith("Description")
              ? 90
              : column.startsWith("Path")
                ? 15
                : Infinity;
          assert.ok(googleWidth(row[index]) <= limit, `${column}: ${row[index]}`);
        });
      }
    )
  );
  const home = { url: "https://a.example/", static: { title: "a", h1s: ["広".repeat(20), "広".repeat(15)] } };
  const { headlines } = adCopyDraft({ home, host: "a.example" });
  assert.ok(headlines.includes("広".repeat(15)));
  assert.ok(!headlines.includes("広".repeat(20)));
});
