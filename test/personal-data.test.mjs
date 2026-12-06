import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { deflateRawSync, deflateSync } from "node:zlib";
import { auditUrl } from "../server/audit/engine.js";
import {
  findPersonalData,
  personalDataFindings,
  pdfText,
  redactEmail,
  redactNumber,
  xlsxText
} from "../shared/personal-data.js";

const people = Array.from({ length: 12 }, (_, i) => `member${i + 1}@club-mail.org`);

function makePdf(text) {
  const content = deflateSync(Buffer.from(`BT /F1 12 Tf 72 700 Td (${text}) Tj ET`, "latin1"));
  return Buffer.concat([
    Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Length ${content.length} /Filter /FlateDecode >>\nstream\n`, "latin1"),
    content,
    Buffer.from("\nendstream\nendobj\n%%EOF\n", "latin1")
  ]);
}

function makeXlsx(sharedStrings) {
  const name = Buffer.from("xl/sharedStrings.xml");
  const raw = Buffer.from(sharedStrings);
  const data = deflateRawSync(raw);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(raw.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(raw.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42);
  const centralOffset = local.length + name.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(centralOffset, 16);
  return Buffer.concat([local, name, data, central, name, end]);
}

test("personal data is counted, checksummed and only kept as redacted samples", () => {
  const facts = findPersonalData(
    `${people.join(", ")} Call +44 20 7946 0958 or 020 7946 0959. Team photo logo@2x.png. Order 2026-12-05.
     SSN: 123-45-6789. NI number AB 12 34 56 C. CPF 529.982.247-25 and 111.111.111-11. Aadhaar 2345 6789 0123.`,
    { links: ["mailto:boss@club-mail.org?subject=Hi", "tel:+1-202-555-0143"] }
  );
  assert.equal(facts.emails, 13);
  assert.equal(facts.phones, 3);
  assert.deepEqual(facts.emailSamples[0], "m•••@c•••.org");
  assert.deepEqual(
    facts.ids.map((id) => [id.kind, id.count]),
    [
      ["us-ssn", 1],
      ["uk-nino", 1],
      ["br-cpf", 1]
    ],
    "the invalid CPF and the bad-checksum Aadhaar are ignored"
  );
  assert.equal(facts.ids[0].samples[0], "•••-••-••89");
  assert.ok(!JSON.stringify(facts).includes("member1@"), "no full address is kept");
  assert.equal(redactEmail("jane.doe@example.co.uk"), "j•••@e•••.uk");
  assert.equal(redactNumber("+44 20 7946 0958"), "+•• •• •••• ••58");
  assert.deepEqual(findPersonalData("Ref 123-45-6789 is a part number.").ids, [], "SSN shapes need SSN wording nearby");
});

test("text comes out of compressed PDFs and Excel files", async () => {
  assert.match(await pdfText(makePdf("Contact jane@club-mail.org")), /jane@club-mail\.org/);
  const xlsx = makeXlsx(`<sst><si><t>${people.slice(0, 4).join("</t></si><si><t>")}</t></si></sst>`);
  assert.equal(findPersonalData(await xlsxText(xlsx)).emails, 4);
});

test("findings stay quiet for a normal contact page", () => {
  const page = { url: "https://a.example/contact", personalData: findPersonalData("hello@a.example, +1 202 555 0143") };
  assert.deepEqual(personalDataFindings({ pages: [page], documents: [] }), []);
});

test("a real audit finds contact lists, ID numbers, and personal data in public CSV, Excel and PDF files", async () => {
  const csv = `name,email,phone\n${people.map((email, i) => `Member ${i},${email},+44 20 7946 ${String(1000 + i)}`).join("\n")}\n`;
  const files = {
    "/": [
      "text/html",
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Club | Acme</title></head><body><main>
      <h1>Members</h1><p>${"The Acme club meets every week to talk about widgets. ".repeat(20)}</p>
      <ul>${people.map((email) => `<li><a href="mailto:${email}">${email}</a></li>`).join("")}</ul>
      <p>Treasurer SSN: 123-45-6789</p>
      <a href="/members.csv">Members CSV</a> <a href="/roster.xlsx">Roster</a> <a href="/minutes.pdf">Minutes</a>
      </main></body></html>`
    ],
    "/members.csv": ["text/csv", csv],
    "/roster.xlsx": [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      makeXlsx(`<sst><si><t>${people.slice(0, 5).join("</t></si><si><t>")}</t></si></sst>`)
    ],
    "/minutes.pdf": ["application/pdf", makePdf(people.join(" "))]
  };
  const server = http.createServer((request, response) => {
    const file = files[request.url];
    response.writeHead(file ? 200 : 404, { "content-type": file ? file[0] : "text/plain" });
    response.end(file ? file[1] : "Not found");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const report = await auditUrl(`${origin}/`, { maxPages: 1, pageSpeed: false, renderedCrawlTarget: 0 });
    const byTitle = (title) => report.findings.find((item) => item.title === title);
    assert.match(
      byTitle("National ID or tax numbers are published on the site")?.evidence,
      /\/: 1 US Social Security numbers \(e\.g\. •••-••-••89\)/
    );
    assert.match(
      byTitle("Pages list many email addresses or phone numbers")?.evidence,
      /12 email addresses \(e\.g\. m•••@c•••\.org/
    );
    const sheets = byTitle("Public spreadsheets contain personal data");
    assert.match(sheets?.evidence, /\/members\.csv: 12 email addresses/);
    assert.match(sheets.evidence, /\/roster\.xlsx: 5 email addresses/);
    assert.match(
      byTitle("Public PDFs list many email addresses or phone numbers")?.evidence,
      /\/minutes\.pdf: 12 email addresses/
    );
    const ours = report.findings.filter((item) => /personal data|ID or tax|email addresses or phone/.test(item.title));
    const saved = JSON.stringify(ours) + JSON.stringify(report.pages.map((page) => page.personalData));
    assert.ok(
      !saved.includes("member1@club-mail.org") && !saved.includes("123-45-6789"),
      "only redacted samples are saved"
    );
  } finally {
    server.close();
  }
});
