import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { csvCell, safeCell, tableCsv, tableFilename, tableTsv, tsvCell } from "../shared/table-csv.js";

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
    } else if (char === "\r" && body[index + 1] === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      index += 1;
    } else cell += char;
  }
  return rows;
}

test("CSV cells quote commas, quotes and line breaks", () => {
  assert.equal(csvCell("plain"), "plain");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell("line\nbreak"), '"line\nbreak"');
  assert.equal(csvCell("carriage\rreturn"), '"carriage\rreturn"');
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(undefined), "");
  assert.equal(csvCell(-12.5), "-12.5");
  assert.equal(csvCell(Number.NaN), "");
  assert.equal(csvCell(["a", "b"]), "a | b");
});

test("cells that a spreadsheet would run as a formula get a leading apostrophe", () => {
  for (const value of ["=1+1", "+44 20", "-cmd", "@SUM(A1)", "\tx", "\rx"]) {
    assert.equal(safeCell(value), `'${value}`);
  }
  assert.equal(csvCell('=HYPERLINK("x","y")'), `"'=HYPERLINK(""x"",""y"")"`);
  assert.equal(tsvCell("=1+1"), "'=1+1");
  assert.equal(safeCell("a=b"), "a=b");
});

test("a table becomes CSV with a BOM and CRLF, and TSV with one line per row", () => {
  const rows = [
    ["Page", "Clicks"],
    ["/a, b", 3],
    ["/tab\there\nnext", 4]
  ];
  assert.equal(tableCsv(rows), '\uFEFFPage,Clicks\r\n"/a, b",3\r\n"/tab\there\nnext",4\r\n');
  assert.equal(tableTsv(rows), "Page\tClicks\n/a, b\t3\n/tab here next\t4");
});

test("file names are safe and always end in .csv", () => {
  assert.equal(tableFilename("https://Example.com/-problems"), "example.com-problems.csv");
  assert.equal(tableFilename(""), "table.csv");
  assert.equal(tableFilename("../../etc passwd"), "..-..-etc-passwd.csv");
});

test("any table round-trips through CSV and TSV with no live formula", () => {
  const cell = fc.oneof(
    fc.string(),
    fc.string({ unit: fc.constantFrom("=", "+", "-", "@", ",", '"', "\n", "\r", "\t", "a", " ") }),
    fc.integer(),
    fc.constant(null)
  );
  fc.assert(
    fc.property(fc.array(fc.array(cell, { minLength: 1, maxLength: 5 }), { minLength: 1, maxLength: 8 }), (rows) => {
      const width = rows[0].length;
      const table = rows.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? ""));
      const parsed = parseCsv(tableCsv(table));
      assert.deepEqual(
        parsed,
        table.map((row) => row.map(safeCell))
      );
      parsed.forEach((row, rowIndex) =>
        row.forEach((value, index) => {
          if (typeof table[rowIndex][index] !== "number") assert.doesNotMatch(value, /^[=+\-@\t\r]/);
        })
      );
      const lines = tableTsv(table).split("\n");
      assert.equal(lines.length, table.length);
      lines.forEach((line, rowIndex) => {
        const values = line.split("\t");
        assert.equal(values.length, width);
        values.forEach((value, index) => {
          if (typeof table[rowIndex][index] !== "number") assert.doesNotMatch(value, /^[=+\-@]/);
        });
      });
    }),
    { numRuns: 300 }
  );
});
