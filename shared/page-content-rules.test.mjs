import assert from "node:assert/strict";
import test from "node:test";
import {
  PAGE_CONTENT_LIMITS,
  genericTitleSegment,
  hasPriceText,
  imageBaseName,
  isGenericImageName,
  isWeakAlt,
  pageContentFindings,
  preambleOpener,
  slopHits,
  softNotFoundFinding,
  staleTitleYear,
  titleH1Disagree,
  topicTokens,
  vagueAnchors,
  vagueHeadings
} from "./page-content-rules.js";

const RUNS = 300;

/** @param {number} seed */
function rng(seed) {
  let state = seed >>> 0 || 1;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  return {
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (items) => items[Math.floor(next() * items.length)],
    bool: () => next() < 0.5,
    word() {
      const letters = "abcdefghijklmnopqrstuvwxyz";
      let out = "";
      for (let i = this.int(3, 9); i > 0; i -= 1) out += letters[this.int(0, 25)];
      return out;
    },
    text(min = 0, max = 30) {
      const parts = [];
      for (let i = this.int(min, max); i > 0; i -= 1) parts.push(this.word());
      return parts.join(" ");
    }
  };
}

/** @param {(r: ReturnType<typeof rng>, seed: number) => void} property */
function forAll(property) {
  for (let seed = 1; seed <= RUNS; seed += 1) {
    try {
      property(rng(seed * 2654435761), seed);
    } catch (error) {
      error.message = `seed ${seed}: ${error.message}`;
      throw error;
    }
  }
}

function page(rendered = {}, staticFacts = null, url = "https://public.example/guide") {
  return {
    url,
    rendered: {
      finalUrl: url,
      title: "Widget repair guide for small workshops",
      h1s: ["Widget repair guide"],
      headings: [{ level: "h1", text: "Widget repair guide" }],
      images: [],
      internalLinks: [],
      externalLinks: [],
      schemaTypes: [],
      wordCount: 400,
      bodyText: "",
      leadText: "",
      tableCount: 0,
      videoEmbeds: [],
      openGraph: {},
      ...rendered
    },
    static: staticFacts
  };
}

const titles = (findings) => findings.map((finding) => finding.title);

test("a clean page gets no content findings", () => {
  assert.deepEqual(pageContentFindings(page(), { label: "/guide", currentYear: 2026 }), []);
});

test("every finding is well formed, one per rule, and labelled with the page", () => {
  forAll((r) => {
    const label = `/${r.word()}`;
    const findings = pageContentFindings(
      page({
        title: r.pick(["Vite + React + TS", "Best widgets in 2019", r.text(1, 8)]),
        h1s: [r.text(1, 6)],
        headings: Array.from({ length: r.int(0, 8) }, () => ({
          level: r.pick(["h1", "h2", "h3"]),
          text: r.pick(["Overview", "Conclusion", r.text(1, 4)])
        })),
        leadText: r.pick(["In today's fast-paced world " + r.text(), r.text()]),
        bodyText: r.pick(["delve seamless cutting-edge leverage", r.text(0, 200)]),
        wordCount: r.int(0, 3000),
        tableCount: r.int(0, 1),
        images: Array.from({ length: r.int(0, 6) }, () => ({
          src: `https://public.example/${r.pick(["IMG_2034", "hero", r.word()])}.${r.pick(["jpg", "webp", "svg"])}`,
          alt: r.pick(["", "Image of a chart", r.text(1, 6)]),
          width: r.bool() ? "800" : null,
          height: r.bool() ? "600" : null,
          loading: r.pick(["", "lazy", "eager"]),
          fetchpriority: r.pick(["", "high"])
        })),
        internalLinks: Array.from({ length: r.int(0, 6) }, () => ({ text: r.pick(["Learn more", r.text(1, 3)]) })),
        videoEmbeds: r.bool() ? ["https://www.youtube.com/embed/abc123"] : []
      }),
      { label, currentYear: 2026 }
    );
    const seen = new Set();
    for (const finding of findings) {
      assert.ok(["critical", "warning", "notice"].includes(finding.severity));
      assert.ok(finding.title.endsWith(` on ${label}`), finding.title);
      assert.ok(finding.why && finding.evidence && finding.fix && finding.acceptance);
      assert.ok(finding.estimatedEffort && finding.workType);
      assert.equal(seen.has(finding.title), false, `duplicate rule ${finding.title}`);
      seen.add(finding.title);
    }
  });
});

test("content findings never fire on a page with no facts", () => {
  assert.deepEqual(pageContentFindings({}, { label: "/" }), []);
  assert.deepEqual(pageContentFindings(page({ title: "", h1s: [], leadText: "" }), { label: "/" }), []);
});

test("scaffold and placeholder titles are generic; descriptive titles are not", () => {
  for (const title of [
    "Vite + React + TS",
    "Create Next App",
    "Home | Acme Widgets",
    "Acme Widgets - Home",
    "Welcome"
  ]) {
    assert.notEqual(genericTitleSegment(title), "", title);
  }
  for (const title of ["Home repair loans for first-time buyers", "Acme | Widget repair | Home", "Pricing | Acme"]) {
    assert.equal(genericTitleSegment(title), "", title);
  }
});

test("a generic title is reported once and only when the weak-title rule did not already fire", () => {
  const long = pageContentFindings(page({ title: "Home | Acme Widgets" }), { label: "/", currentYear: 2026 });
  assert.deepEqual(
    titles(long).filter((title) => title.startsWith("Generic title")),
    ["Generic title on /"]
  );
  const short = pageContentFindings(page({ title: "Home" }), { label: "/", currentYear: 2026 });
  assert.equal(
    titles(short).some((title) => title.startsWith("Generic title")),
    false
  );
});

test("property: a stale title year is always in the past, within ten years, and in the title", () => {
  forAll((r) => {
    const year = r.int(2000, 2099);
    const current = r.int(2000, 2099);
    const title = `${r.pick(["Best", "Top", "Guide:", "Ideas", r.word()])} ${r.word()} ${r.pick(["in", "(", ""])}${year}${r.pick([")", ""])}`;
    const stale = staleTitleYear(title, current);
    if (stale) {
      assert.ok(stale < current && stale >= current - 10);
      assert.ok(title.includes(String(stale)));
    }
    assert.equal(staleTitleYear(title.replace(String(year), String(current)), current), 0);
  });
});

test("a past year in a list or guide title is stale; a founding year is not", () => {
  assert.equal(staleTitleYear("Best CRM tools in 2024", 2026), 2024);
  assert.equal(staleTitleYear("Acme, trusted since 2010", 2026), 0);
  assert.equal(staleTitleYear("Best CRM tools in 2026", 2026), 0);
  assert.equal(staleTitleYear("Best CRM tools in 2024", undefined), 0);
});

test("property: title/H1 disagreement is symmetric and never fires when they share a topic word", () => {
  forAll((r) => {
    const shared = r.word() + r.word();
    const a = `${r.text(1, 5)} ${shared}`;
    const b = `${shared} ${r.text(1, 5)}`;
    assert.equal(titleH1Disagree(a, b), false);
    const x = r.text(0, 6);
    const y = r.text(0, 6);
    assert.equal(titleH1Disagree(x, y), titleH1Disagree(y, x));
    assert.equal(titleH1Disagree(x, x), false);
  });
});

test("title/H1 disagreement ignores case, plurals and stop words", () => {
  assert.equal(titleH1Disagree("Widget Repairs for Workshops", "How we repair widgets"), false);
  assert.equal(titleH1Disagree("Acme invoicing software", "Ship faster with fewer meetings"), true);
  assert.deepEqual([...topicTokens("The Best Widgets")], ["widget"]);
});

test("property: slop hits are distinct, case-insensitive and monotone under appending text", () => {
  forAll((r) => {
    const base = `${r.text()} ${r.pick(["delve into", "seamless", "leverage", ""])} ${r.text()}`;
    const more = `${base} ${r.pick(["cutting-edge", "world-class", "moreover", r.text(1, 5)])}`;
    const a = slopHits(base).phrases;
    const b = slopHits(more).phrases;
    assert.equal(new Set(a).size, a.length);
    assert.ok(b.length >= a.length);
    assert.deepEqual(slopHits(base.toUpperCase()).phrases, a);
  });
});

test("plain words a real business uses are not slop", () => {
  assert.deepEqual(
    slopHits("Our landscape design team fosters native gardens with robust, crucial features.").phrases,
    []
  );
});

test("AI boilerplate only fires at the threshold", () => {
  const two = page({ bodyText: "We delve into seamless widgets." });
  assert.equal(
    titles(pageContentFindings(two, { label: "/" })).some((t) => t.startsWith("Boilerplate")),
    false
  );
  const three = page({ bodyText: "We delve into seamless, cutting-edge widgets." });
  assert.equal(
    titles(pageContentFindings(three, { label: "/" })).some((t) => t.startsWith("Boilerplate")),
    true
  );
  assert.equal(PAGE_CONTENT_LIMITS.minSlopHits, 3);
});

test("preamble openers are caught at the start of the lead only", () => {
  assert.equal(preambleOpener("In today's fast-paced world, invoices pile up."), "In today's");
  assert.equal(preambleOpener("InvoiceKit sends VAT invoices. Welcome to the future."), "");
});

test("vague headings count H2s only; vague anchors match whole link text only", () => {
  assert.deepEqual(
    vagueHeadings([
      { level: "h2", text: "Overview" },
      { level: "h3", text: "Details" },
      { level: "h2", text: "Overview of widget pricing" },
      { level: "h2", text: "Conclusion." }
    ]),
    ["Overview", "Conclusion."]
  );
  assert.deepEqual(vagueAnchors([{ text: "Read more" }, { text: "Read more about pricing" }, { text: " here " }]), [
    "Read more",
    "here"
  ]);
});

test("long pages need five H2s; short pages do not", () => {
  const h2 = (n) => Array.from({ length: n }, (_, i) => ({ level: "h2", text: `Widget question ${i}` }));
  const has = (rendered) =>
    titles(pageContentFindings(page(rendered), { label: "/" })).some((t) => t.startsWith("Long page"));
  assert.equal(has({ wordCount: 1500, headings: h2(4) }), true);
  assert.equal(has({ wordCount: 1500, headings: h2(5) }), false);
  assert.equal(has({ wordCount: 1100, headings: h2(0) }), false);
});

test("pricing and comparison pages without a table get a notice; other pages never do", () => {
  const has = (rendered, url) =>
    titles(pageContentFindings(page(rendered, null, url), { label: "/" })).some((t) => t.includes("no HTML table"));
  assert.equal(has({}, "https://public.example/pricing"), true);
  assert.equal(has({ title: "Acme vs Globex: which invoicing tool?" }, "https://public.example/x"), true);
  assert.equal(has({ tableCount: 1 }, "https://public.example/pricing"), false);
  assert.equal(has({}, "https://public.example/about"), false);
});

test("prices that exist only after JavaScript are reported; server-rendered prices are not", () => {
  const url = "https://public.example/pricing";
  const has = (renderedBody, staticBody) =>
    titles(
      pageContentFindings(
        page({ bodyText: renderedBody }, staticBody === null ? null : { bodyText: staticBody }, url),
        {
          label: "/pricing"
        }
      )
    ).some((t) => t.startsWith("Pricing content needs JavaScript"));
  assert.equal(has("Starter $19/month", "Loading plans"), true);
  assert.equal(has("Starter $19/month", "Starter $19/month"), false);
  assert.equal(has("Starter $19/month", null), false);
  assert.equal(has("Contact us for a quote", ""), false);
});

test("property: price detection survives any surrounding words", () => {
  forAll((r) => {
    const price = `${r.pick(["$", "€", "£"])}${r.int(1, 9999)}`;
    assert.equal(hasPriceText(`${r.text()} ${price} ${r.text()}`), true);
    assert.equal(hasPriceText(r.text()), false);
  });
});

test("lazy-loading the share image or a high-priority image is a hero LCP problem", () => {
  const find = (images, og) =>
    pageContentFindings(page({ images, openGraph: { image: og } }), { label: "/" }).find((f) =>
      f.title.startsWith("Lazy-loaded hero")
    );
  const hero = {
    src: "https://public.example/cover.webp?w=1200",
    alt: "Cover",
    width: "1",
    height: "1",
    loading: "lazy"
  };
  assert.ok(find([hero], "https://public.example/cover.webp"));
  assert.ok(find([{ ...hero, src: "https://public.example/a.webp", fetchpriority: "high" }], ""));
  assert.equal(
    find([{ ...hero, src: "https://public.example/below.webp" }], "https://public.example/cover.webp"),
    undefined
  );
  assert.equal(find([{ ...hero, loading: "eager" }], "https://public.example/cover.webp"), undefined);
});

test("unsized images are reported; decorative and fully sized ones are not", () => {
  const find = (images) =>
    pageContentFindings(page({ images }), { label: "/" }).find((f) => f.title.startsWith("Images without width"));
  assert.ok(find([{ src: "https://public.example/a.webp", alt: "A", width: "10", height: null }]));
  assert.equal(find([{ src: "https://public.example/a.webp", alt: "A", width: "10", height: "10" }]), undefined);
  assert.equal(find([{ src: "https://public.example/a.webp", alt: "", ariaHidden: true }]), undefined);
});

test("generic file names and weak alt text are recognised", () => {
  for (const src of [
    "https://public.example/IMG_2034.JPG",
    "https://public.example/uploads/image-1.png",
    "https://public.example/screenshot.webp",
    "https://public.example/6f1c2d3e-aaaa-bbbb-cccc-1234567890ab.jpg",
    "https://public.example/_next/image?url=%2Fimages%2Fhero.png&w=1080&q=75"
  ]) {
    assert.equal(isGenericImageName(src), true, src);
  }
  for (const src of [
    "https://public.example/postgres-branch-benchmark.webp",
    "https://public.example/logo.svg",
    "data:image/png;base64,AAAA",
    "not a url"
  ]) {
    assert.equal(isGenericImageName(src), false, src);
  }
  assert.equal(imageBaseName("https://public.example/a/b/hero-shot.webp?x=1"), "hero-shot");
  assert.equal(isWeakAlt("Image of a dashboard"), true);
  assert.equal(isWeakAlt("An infographic showing growth"), true);
  assert.equal(isWeakAlt("IMG_2034.jpg"), true);
  assert.equal(isWeakAlt("Dashboard showing 42 open invoices"), false);
  assert.equal(isWeakAlt(""), false);
});

test("property: file-name and alt rules never throw and are total over arbitrary strings", () => {
  forAll((r) => {
    const value = `${r.pick(["https://", "http://", "", "data:", "//"])}${r.text(0, 3).replace(/ /g, r.pick(["/", "-", "_", "%", "?"]))}`;
    assert.equal(typeof isGenericImageName(value), "boolean");
    assert.equal(typeof isWeakAlt(value), "boolean");
    assert.equal(typeof imageBaseName(value), "string");
  });
});

test("embedded YouTube or Vimeo without VideoObject schema gets a ready snippet", () => {
  const find = (rendered) =>
    pageContentFindings(page(rendered), { label: "/" }).find((f) => f.title.startsWith("Embedded video"));
  const finding = find({ videoEmbeds: ["https://www.youtube-nocookie.com/embed/abc123"] });
  assert.ok(finding);
  assert.match(finding.snippet, /"@type": "VideoObject"/);
  assert.match(finding.snippet, /youtube-nocookie\.com\/embed\/abc123/);
  assert.equal(find({ videoEmbeds: ["https://player.vimeo.com/video/1"], schemaTypes: ["VideoObject"] }), undefined);
  assert.equal(find({ videoEmbeds: ["https://maps.google.com/embed?pb=1"] }), undefined);
});

test("soft 404: a 200 HTML answer for a made-up path is reported; real 404s and non-HTML are not", () => {
  const probeUrl = "https://public.example/seo-fix-kit-missing-page-abc";
  const html = { status: 200, contentType: "text/html", url: probeUrl };
  assert.equal(softNotFoundFinding(html, probeUrl).severity, "warning");
  assert.match(
    softNotFoundFinding({ ...html, url: "https://public.example/" }, probeUrl).evidence,
    /redirected to the homepage/
  );
  assert.equal(softNotFoundFinding({ ...html, status: 404 }, probeUrl), null);
  assert.equal(softNotFoundFinding({ ...html, contentType: "text/plain" }, probeUrl), null);
  assert.equal(softNotFoundFinding(null, probeUrl), null);
});

test("property: soft 404 fires exactly when status is 200 and the body is HTML", () => {
  forAll((r) => {
    const status = r.pick([200, 301, 404, 410, 500, null]);
    const contentType = r.pick(["text/html; charset=utf-8", "application/json", "", "TEXT/HTML"]);
    const fired = Boolean(
      softNotFoundFinding({ status, contentType, url: "https://x.example/p" }, "https://x.example/p")
    );
    assert.equal(fired, status === 200 && /html/i.test(contentType));
  });
});
