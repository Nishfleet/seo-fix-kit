import assert from "node:assert/strict";
import http from "node:http";
import { after, test } from "node:test";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { imageDimensions, svgDimensions } from "../shared/image-size.js";
import { faviconProblem } from "../shared/speed-rules.js";

const png = (width, height) => {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
};
const ico = (...sizes) => {
  const bytes = new Uint8Array(6 + sizes.length * 16);
  bytes.set([0, 0, 1, 0, sizes.length, 0]);
  sizes.forEach(([width, height], index) => bytes.set([width % 256, height % 256], 6 + index * 16));
  return bytes;
};

test("favicon sizes are read from PNG, ICO (largest entry) and SVG", () => {
  assert.deepEqual(imageDimensions(png(32, 32)), { format: "png", width: 32, height: 32 });
  assert.deepEqual(imageDimensions(ico([16, 16], [48, 48], [32, 32])), { format: "ico", width: 48, height: 48 });
  assert.deepEqual(imageDimensions(ico([0, 0])), { format: "ico", width: 256, height: 256 });
  assert.deepEqual(svgDimensions('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40">'), {
    format: "svg",
    width: 120,
    height: 40
  });
  assert.deepEqual(svgDimensions('<svg width="64px" height="64">'), { format: "svg", width: 64, height: 64 });
  assert.equal(svgDimensions("<html>"), null);
});

test("a favicon that is not square, or under 48 px, is named; a square 48 px or SVG icon passes", () => {
  const url = "https://shop.example/favicon.png";
  const probe = (head, contentType = "image/png") => ({ status: 200, contentType, head });
  assert.match(faviconProblem({ url, probe: probe(png(180, 60)) }), /180x60 pixels, not square/);
  assert.match(faviconProblem({ url, probe: probe(ico([16, 16], [32, 32]), "image/x-icon") }), /32x32.*at least 48x48/);
  assert.equal(faviconProblem({ url, probe: probe(png(48, 48)) }), "");
  assert.equal(faviconProblem({ url, probe: probe(ico([16, 16], [64, 64]), "image/x-icon") }), "");
  assert.equal(
    faviconProblem({
      url,
      probe: { status: 200, contentType: "image/svg+xml", body: '<svg viewBox="0 0 16 16"></svg>' }
    }),
    "",
    "an SVG scales, so only its shape counts"
  );
  assert.match(
    faviconProblem({
      url,
      probe: { status: 200, contentType: "image/svg+xml", body: '<svg viewBox="0 0 300 100"></svg>' }
    }),
    /not square/
  );
  assert.equal(faviconProblem({ url, probe: { status: 200, contentType: "image/png" } }), "", "unknown size passes");
});

const servers = [];
after(() => servers.forEach((server) => server.close()));
const words = "Plain words about hand tools and how to use them in a small workshop. ".repeat(30);

const engine = createAuditEngine({
  launchBrowser: async () => ({
    newPage: async () => {
      let body = "";
      let finalUrl = "";
      return {
        async goto(url) {
          const response = await fetch(url);
          body = await response.text();
          finalUrl = response.url;
          return { status: () => response.status };
        },
        async evaluate(fn, ...args) {
          if (args.length) return true;
          return { source: "rendered-dom", ...extractStaticFacts(body, finalUrl) };
        },
        async close() {}
      };
    },
    close: async () => {}
  }),
  pagespeedDisabled: true,
  allowLocalAudits: true,
  clock: { now: () => Date.UTC(2026, 11, 20), sleep: async () => {} }
});

const auditWithIcon = async (icon) => {
  const server = http.createServer((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    if (path === "/icon.png") {
      response.writeHead(200, { "content-type": "image/png" });
      return response.end(icon);
    }
    if (path !== "/") {
      response.writeHead(404, { "content-type": "text/plain" });
      return response.end("missing");
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Hand tools for workshops</title><meta name="description" content="Hand tools for small workshops, tested and explained."><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="/icon.png"></head><body><h1>Hand tools</h1><p>${words}</p></body></html>`
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const report = await engine.auditUrl(`http://127.0.0.1:${server.address().port}/`, {
    maxPages: 1,
    skipCompetitors: true
  });
  return (report.findings || report.issues || []).find((item) => item.title === "Favicon can't be shown in Google");
};

test("a real audit reads the declared favicon's size and reports a wide logo, but not a square icon", async () => {
  const wide = await auditWithIcon(Buffer.from(png(200, 50)));
  assert.ok(wide, "a 200x50 favicon is reported");
  assert.match(JSON.stringify(wide), /200x50 pixels, not square/);
  assert.equal(await auditWithIcon(Buffer.from(png(96, 96))), undefined);
});
