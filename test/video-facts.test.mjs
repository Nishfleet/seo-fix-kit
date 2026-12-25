import assert from "node:assert/strict";
import test from "node:test";
import { createTestD1 } from "./support/d1.mjs";
import {
  VIDEO_FACTS_WINDOW_SECONDS,
  cleanVideoFacts,
  formatTimestamp,
  parseYouTubeUrl,
  timestampSeconds,
  videoFactsPrompt
} from "../shared/video-facts.js";
import { VIDEO_FACTS_COST_USD, videoFactsFor, videoFactsOn } from "../worker/lib/video-facts.js";

const NOW = Date.parse("2026-12-25T10:00:00.000Z");
const ID = "dQw4w9WgXcQ";

test("YouTube links of every common shape give one canonical watch link, and anything else is refused", () => {
  const want = { id: ID, url: `https://www.youtube.com/watch?v=${ID}` };
  for (const link of [
    `https://www.youtube.com/watch?v=${ID}&t=42s`,
    `https://youtube.com/watch?v=${ID}`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}?si=share`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `  https://www.youtube.com/watch?v=${ID}  `
  ])
    assert.deepEqual(parseYouTubeUrl(link), want, link);
  for (const link of [
    "",
    "not a url",
    `https://www.youtube.com/watch?v=${ID.slice(1)}`,
    `https://evil.example/watch?v=${ID}`,
    `https://youtube.com.evil.example/watch?v=${ID}`,
    `javascript:alert("${ID}")`,
    "https://www.youtube.com/@somechannel",
    `ftp://youtu.be/${ID}`
  ])
    assert.equal(parseYouTubeUrl(link), null, link);
});

test("timestamps read as M:SS or H:MM:SS and round-trip", () => {
  assert.equal(timestampSeconds("0:07"), 7);
  assert.equal(timestampSeconds("12:30"), 750);
  assert.equal(timestampSeconds("1:02:03"), 3723);
  for (const bad of ["", "12", "1:60", "1:61:00", "abc", "-1:00", "1:2"])
    assert.equal(timestampSeconds(bad), null, bad);
  assert.equal(formatTimestamp(7), "0:07");
  assert.equal(formatTimestamp(750), "12:30");
  assert.equal(formatTimestamp(3723), "1:02:03");
});

test("model facts are kept only with a real timestamp inside the part read, deduplicated, in order and linked", () => {
  const facts = cleanVideoFacts(
    {
      facts: [
        {
          fact: "They cut page weight by 40% in March",
          timestamp: "4:10",
          quote: "we cut  page weight by forty percent"
        },
        { fact: "  The new course launches in January  ", timestamp: "0:45" },
        { fact: "the new course launches in january", timestamp: "0:50" },
        { fact: "NOT FOUND", timestamp: "1:00" },
        { fact: "No time given", timestamp: "" },
        { fact: "Past the part read", timestamp: formatTimestamp(VIDEO_FACTS_WINDOW_SECONDS + 1) },
        { fact: "", timestamp: "2:00" }
      ]
    },
    { id: ID }
  );
  assert.deepEqual(facts, [
    {
      fact: "The new course launches in January",
      timestamp: "0:45",
      seconds: 45,
      quote: "",
      url: `https://www.youtube.com/watch?v=${ID}&t=45s`
    },
    {
      fact: "They cut page weight by 40% in March",
      timestamp: "4:10",
      seconds: 250,
      quote: "we cut page weight by forty percent",
      url: `https://www.youtube.com/watch?v=${ID}&t=250s`
    }
  ]);
  assert.deepEqual(cleanVideoFacts(null, { id: ID }), []);
  const many = {
    facts: Array.from({ length: 9 }, (_, index) => ({ fact: `Fact ${index}`, timestamp: `0:0${index}` }))
  };
  assert.equal(cleanVideoFacts(many, { id: ID }).length, 5);
});

test("the prompt asks only for facts said in the video, with timestamps, and allows an empty answer", () => {
  const prompt = videoFactsPrompt({ prospect: "fernway.example", site: "acme.example" });
  assert.match(prompt, /from fernway\.example/);
  assert.match(prompt, /Only list what is said or shown in this video/);
  assert.match(prompt, /never guess/);
  assert.match(prompt, /timestamp/);
  assert.match(prompt, /\{"facts": \[\]\}/);
});

function setup(extra = {}) {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "paid",
    owner_email: "owner@example.com",
    offer_key: "agency_workspace",
    status: "active",
    created_at: new Date(NOW).toISOString(),
    updated_at: new Date(NOW).toISOString()
  });
  return {
    WAITLIST_DB: db,
    VIDEO_FACTS_ENABLED: "true",
    AI_VISIBILITY_GEMINI_API_KEY: "test-key",
    ...extra
  };
}

const input = (videoUrl = `https://youtu.be/${ID}`) => ({
  ownerEmail: "owner@example.com",
  report: { id: "r1", url: "https://acme.example/" },
  videoUrl,
  prospect: "https://www.fernway.example/blog"
});

const geminiReply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("the feature stays off unless it is switched on and the Gemini key is set, and an off call costs nothing", async () => {
  assert.equal(videoFactsOn({}), false);
  assert.equal(videoFactsOn({ VIDEO_FACTS_ENABLED: "true" }), false);
  assert.equal(videoFactsOn({ AI_VISIBILITY_GEMINI_API_KEY: "k" }), false);
  assert.equal(videoFactsOn({ VIDEO_FACTS_ENABLED: "TRUE", AI_VISIBILITY_GEMINI_API_KEY: "k" }), true);
  let called = false;
  await assert.rejects(
    videoFactsFor(setup({ VIDEO_FACTS_ENABLED: "" }), input(), {
      fetcher: async () => ((called = true), geminiReply({})),
      now: NOW
    }),
    (error) => error.status === 503 && error.code === "VIDEO_FACTS_OFF"
  );
  assert.equal(called, false);
});

test("a bad link and an unpaid owner are refused before any model call", async () => {
  let called = false;
  const fetcher = async () => ((called = true), geminiReply({}));
  await assert.rejects(
    videoFactsFor(setup(), input("https://vimeo.com/123"), { fetcher, now: NOW }),
    (error) => error.status === 400 && error.code === "BAD_VIDEO_URL"
  );
  await assert.rejects(
    videoFactsFor(setup(), { ...input(), ownerEmail: "free@example.com" }, { fetcher, now: NOW }),
    (error) => error.status === 402
  );
  assert.equal(called, false);
});

test("Gemini gets the canonical YouTube link, the first 20 minutes at low resolution, and a JSON schema", async () => {
  const env = setup();
  let sent;
  const result = await videoFactsFor(env, input(), {
    now: NOW,
    fetcher: async (url, init) => {
      sent = { url: String(url), headers: init.headers, body: JSON.parse(init.body) };
      return geminiReply({
        candidates: [
          {
            content: {
              parts: [
                { text: JSON.stringify({ facts: [{ fact: "Traffic doubled after the redesign", timestamp: "3:05" }] }) }
              ]
            }
          }
        ],
        usageMetadata: { promptTokenCount: 72000, candidatesTokenCount: 120 }
      });
    }
  });
  assert.match(sent.url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/[^/]+:generateContent$/);
  assert.equal(sent.headers["x-goog-api-key"], "test-key");
  const [videoPart, textPart] = sent.body.contents[0].parts;
  assert.deepEqual(videoPart, {
    fileData: { fileUri: `https://www.youtube.com/watch?v=${ID}` },
    videoMetadata: { startOffset: "0s", endOffset: "1200s" }
  });
  assert.match(textPart.text, /from fernway\.example/);
  assert.match(textPart.text, /acme\.example/);
  assert.equal(sent.body.generationConfig.responseMimeType, "application/json");
  assert.equal(sent.body.generationConfig.mediaResolution, "MEDIA_RESOLUTION_LOW");
  assert.ok(sent.body.generationConfig.responseSchema.properties.facts);
  assert.deepEqual(result, {
    video: `https://www.youtube.com/watch?v=${ID}`,
    readSeconds: 1200,
    facts: [
      {
        fact: "Traffic doubled after the redesign",
        timestamp: "3:05",
        seconds: 185,
        quote: "",
        url: `https://www.youtube.com/watch?v=${ID}&t=185s`
      }
    ]
  });
  const spend = await env.WAITLIST_DB.prepare(
    "SELECT usd FROM vendor_spend WHERE owner_email = ? AND vendor = 'gemini-video-facts'"
  )
    .bind("owner@example.com")
    .first();
  assert.equal(Number(spend?.usd), VIDEO_FACTS_COST_USD, "the call is charged to the owner's allowance");
});

test("a private or missing video gets a plain message and its charge back", async () => {
  const env = setup();
  await assert.rejects(
    videoFactsFor(env, input(), { now: NOW, fetcher: async () => geminiReply({ error: { message: "x" } }, 403) }),
    (error) => error.status === 422 && error.code === "VIDEO_UNREADABLE" && /public/.test(error.message)
  );
  const spend = await env.WAITLIST_DB.prepare(
    "SELECT usd FROM vendor_spend WHERE owner_email = ? AND vendor = 'gemini-video-facts'"
  )
    .bind("owner@example.com")
    .first();
  assert.ok(!spend || Number(spend.usd) === 0, "nothing is charged when Gemini refuses the video");
});
