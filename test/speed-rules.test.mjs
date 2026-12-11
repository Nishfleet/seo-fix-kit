import assert from "node:assert/strict";
import test from "node:test";
import { assetSummary, speedFindings } from "../shared/speed-rules.js";

const ORIGIN = "https://shop.example";
const asset = (path, extra) => ({
  url: `${ORIGIN}${path}`,
  type: "script",
  status: 200,
  cacheControl: "",
  contentEncoding: "",
  contentLength: 0,
  ...extra
});

test("server, caching, font and image delivery problems each raise one finding", () => {
  const rendered = {
    navigationTiming: {
      startTimeMs: 0,
      responseStartMs: 2100,
      protocol: "http/1.1",
      decodedBodySize: 40000,
      encodedBodySize: 40000
    },
    fontsWithoutDisplay: ["Brand Sans"],
    viewportHeight: 800,
    assetHeaders: [
      asset("/app.js", { contentLength: 90000 }),
      asset("/a.css", { type: "stylesheet", cacheControl: "max-age=60", contentEncoding: "br", contentLength: 9000 }),
      asset("/logo.png", { type: "image", cacheControl: "no-cache" }),
      asset("/v1.js", { cacheControl: "public, max-age=31536000, immutable", contentEncoding: "gzip" }),
      { ...asset("/cdn.js"), url: "https://cdn.example/x.js" }
    ],
    images: [
      { src: `${ORIGIN}/hero.jpg`, naturalWidth: 2400, displayWidth: 600, top: 100, loading: "", responsive: false },
      ...[1, 2, 3].map((n) => ({
        src: `${ORIGIN}/g${n}.jpg`,
        naturalWidth: 400,
        displayWidth: 400,
        top: 3000,
        loading: "",
        responsive: false
      }))
    ]
  };
  const summary = assetSummary(rendered, `${ORIGIN}/`);
  assert.deepEqual(summary.uncompressed, [`${ORIGIN}/app.js`]);
  assert.equal(summary.shortCache.length, 3);
  const page = { url: `${ORIGIN}/`, finalUrl: `${ORIGIN}/`, renderMode: "rendered", rendered, assetSummary: summary };
  const found = speedFindings({ pages: [page], hasFavicon: false });
  assert.deepEqual(found.map((item) => `${item.severity} ${item.title}`).sort(), [
    "notice Images below the fold load straight away",
    "notice No favicon",
    "notice Site is served over HTTP/1.1",
    "notice Static files are cached for less than a day",
    "notice Web fonts hide text while loading",
    "warning Images are much larger than they display",
    "warning Slow server response (TTFB)",
    "warning Text files are sent without compression"
  ]);
});

test("a fast, well-configured page and any plain-http or unrendered page stay quiet", () => {
  const good = {
    url: `${ORIGIN}/`,
    finalUrl: `${ORIGIN}/`,
    renderMode: "rendered",
    rendered: {
      navigationTiming: {
        startTimeMs: 0,
        responseStartMs: 300,
        protocol: "h2",
        decodedBodySize: 40000,
        encodedBodySize: 9000
      },
      fontsWithoutDisplay: [],
      images: [{ src: `${ORIGIN}/hero.jpg`, naturalWidth: 2400, displayWidth: 600, top: 0, responsive: true }]
    },
    assetSummary: { checked: 4, shortCache: [], uncompressed: [] }
  };
  assert.deepEqual(speedFindings({ pages: [good] }), []);
  const plain = {
    ...good,
    url: "http://shop.example/",
    finalUrl: "http://shop.example/",
    rendered: { navigationTiming: { responseStartMs: 5000, protocol: "http/1.1" } }
  };
  assert.deepEqual(speedFindings({ pages: [plain] }), []);
});

test("an HTTP/1.1 reading is not reported when the server advertises HTTP/2 or HTTP/3 or is Cloudflare", () => {
  const page = (headers) => ({
    url: `${ORIGIN}/`,
    finalUrl: `${ORIGIN}/`,
    renderMode: "rendered",
    headers,
    rendered: {
      navigationTiming: { startTimeMs: 0, responseStartMs: 200, protocol: "http/1.1" },
      fontsWithoutDisplay: [],
      images: []
    },
    assetSummary: { checked: 0, shortCache: [], uncompressed: [] }
  });
  const titles = (headers) => speedFindings({ pages: [page(headers)] }).map((item) => item.title);
  assert.ok(titles({}).includes("Site is served over HTTP/1.1"));
  assert.ok(titles({ server: "nginx", "alt-svc": "clear" }).includes("Site is served over HTTP/1.1"));
  assert.ok(!titles({ "Alt-Svc": 'h3=":443"; ma=86400' }).includes("Site is served over HTTP/1.1"));
  assert.ok(!titles({ "alt-svc": 'h2=":443"' }).includes("Site is served over HTTP/1.1"));
  assert.ok(!titles({ server: "cloudflare" }).includes("Site is served over HTTP/1.1"));
  assert.ok(!titles({ "cf-ray": "a1b2c3-LHR" }).includes("Site is served over HTTP/1.1"));
});
