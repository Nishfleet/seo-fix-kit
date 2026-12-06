import assert from "node:assert/strict";
import test from "node:test";
import {
  appProbeTargets,
  mediaAppFindings,
  podcastFeedFacts,
  videoProbeTargets,
  youtubeId,
  youtubeOembedUrl
} from "../shared/media-app-rules.js";
import { siteSignalFacts } from "../shared/site-signal-rules.js";

const titles = (findings) => findings.map((finding) => finding.title);

test("YouTube embeds are probed once each, and deleted or private ones are flagged", () => {
  assert.equal(youtubeId("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0"), "dQw4w9WgXcQ");
  const pages = [
    {
      url: "https://a.example/",
      rendered: {
        videoEmbeds: ["https://www.youtube.com/embed/aaaaaaaaaaa", "https://www.youtube.com/embed/bbbbbbbbbbb"]
      }
    },
    { url: "https://a.example/b", rendered: { videoEmbeds: ["https://www.youtube.com/embed/aaaaaaaaaaa"] } }
  ];
  const targets = videoProbeTargets(pages);
  assert.deepEqual(
    targets.map((video) => [video.id, video.pages.length]),
    [
      ["aaaaaaaaaaa", 2],
      ["bbbbbbbbbbb", 1]
    ]
  );
  assert.match(
    youtubeOembedUrl("aaaaaaaaaaa"),
    /^https:\/\/www\.youtube\.com\/oembed\?url=.*v%3Daaaaaaaaaaa&format=json$/
  );
  const findings = mediaAppFindings({
    probes: {
      videos: [
        { ...targets[0], status: 404 },
        { ...targets[1], status: 401 },
        { id: "ccccccccccc", pages: ["https://a.example/c"], status: 200 }
      ]
    }
  });
  assert.deepEqual(titles(findings), ["Embedded YouTube videos no longer play"]);
  assert.match(
    findings[0].evidence,
    /aaaaaaaaaaa \(deleted or never existed\).*bbbbbbbbbbb \(private or embedding turned off\)/
  );
  assert.doesNotMatch(findings[0].evidence, /ccccccccccc/);
});

test("App Store IDs come from the Smart App Banner and store links, and missing apps are flagged", () => {
  const html =
    '<html><head><meta name="apple-itunes-app" content="app-id=123456789, app-argument=x"><link rel="alternate" type="application/rss+xml" href="/podcast.xml"></head><body><a href="https://apps.apple.com/us/app/acme/id987654321">App</a></body></html>';
  const facts = siteSignalFacts(html, html, "https://a.example/");
  assert.deepEqual(facts.appIds, ["123456789", "987654321"]);
  assert.deepEqual(facts.feeds, ["https://a.example/podcast.xml"]);
  const pages = [{ static: { hygiene: { technical: { signals: facts } } } }];
  assert.deepEqual(appProbeTargets(pages), ["123456789", "987654321"]);
  const findings = mediaAppFindings({
    probes: {
      apps: [
        { id: "123456789", found: false },
        { id: "987654321", found: true }
      ]
    }
  });
  assert.deepEqual(titles(findings), ["The site points to an App Store app that doesn't exist"]);
  assert.match(findings[0].evidence, /123456789/);
  assert.doesNotMatch(findings[0].evidence, /987654321/);
});

test("podcast feeds without Podcasting 2.0 transcripts or chapters get a notice", () => {
  const item = (extra = "") =>
    `<item><title>Ep</title><enclosure url="https://a.example/1.mp3" type="audio/mpeg" length="1"/>${extra}</item>`;
  const feed = `<rss xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel>${item()}${item()}${item('<podcast:transcript url="t.vtt" type="text/vtt"/>')}</channel></rss>`;
  const facts = podcastFeedFacts(feed);
  assert.deepEqual(facts, { episodes: 3, transcripts: 1, chapters: 0, namespace: false });
  assert.equal(podcastFeedFacts("<rss><channel><item><title>Blog</title></item></channel></rss>"), null);
  const findings = mediaAppFindings({ probes: { podcast: { url: "https://a.example/podcast.xml", ...facts } } });
  assert.deepEqual(titles(findings), ["Podcast episodes have no transcripts or chapters in the feed"]);
  assert.match(
    findings[0].evidence,
    /1 of 3 episodes have a transcript tag, 0 have chapters, and the feed doesn't declare/
  );
});

test("BIMI: suggested once DMARC enforces, and broken records are flagged", () => {
  const dns = (dmarc, bimi = "") => ({ ok: true, domain: "a.example", spf: [], dmarc, bimi });
  assert.deepEqual(titles(mediaAppFindings({ emailDns: dns("v=DMARC1; p=reject") })), [
    "Your brand logo could show next to your emails"
  ]);
  assert.deepEqual(
    titles(mediaAppFindings({ emailDns: dns("v=DMARC1; p=none", "v=BIMI1; l=https://a.example/logo.svg") })),
    ["The BIMI logo record has no effect without an enforcing DMARC policy"]
  );
  assert.deepEqual(
    titles(mediaAppFindings({ emailDns: dns("v=DMARC1; p=quarantine", "v=BIMI1; l=http://a.example/logo.png") })),
    ["The BIMI record's logo isn't an HTTPS SVG"]
  );
  assert.deepEqual(
    mediaAppFindings({
      emailDns: dns("v=DMARC1; p=reject", "v=BIMI1; l=https://a.example/logo.svg; a=https://a.example/vmc.pem")
    }),
    []
  );
  assert.deepEqual(mediaAppFindings({ emailDns: dns("v=DMARC1; p=none") }), []);
  assert.deepEqual(mediaAppFindings({ emailDns: { ok: false } }), []);
});
