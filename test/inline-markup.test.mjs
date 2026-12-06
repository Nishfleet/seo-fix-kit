import assert from "node:assert/strict";
import test from "node:test";
import { backgroundImageFindings } from "../shared/background-image-rules.js";
import { inlineSchemaJson, microdataItems, rdfaItems } from "../shared/inline-markup.js";
import { structuredDataProblems } from "../shared/site-audit-rules.js";

test("microdata and RDFa are read into items and checked like JSON-LD", () => {
  const html = `<script>var x = '<div itemscope itemtype="https://schema.org/Recipe">';</script>
<div itemscope itemtype="https://schema.org/Product"><h1 itemprop="name">Shoe &amp; Co</h1><img itemprop="image" src="/a.jpg">
<div itemprop="offers" itemscope itemtype="https://schema.org/Offer"><meta itemprop="priceCurrency" content="USD"></div></div>
<div vocab="https://schema.org/" typeof="Event"><span property="name">Gig</span><time property="startDate" datetime="2026-01-01">Jan</time></div>`;
  assert.deepEqual(microdataItems(html), [
    { "@type": "Product", name: "Shoe & Co", image: "/a.jpg", offers: { "@type": "Offer", priceCurrency: "USD" } }
  ]);
  assert.deepEqual(rdfaItems(html), [{ "@type": "Event", name: "Gig", startDate: "2026-01-01" }]);
  const problems = structuredDataProblems(inlineSchemaJson(html));
  assert.deepEqual(
    problems.map((item) => [item.type, item.format, item.missing.join("|")]),
    [
      ["Offer", "microdata", "price or priceSpecification"],
      ["Event", "RDFa", "location"]
    ]
  );
  assert.deepEqual(inlineSchemaJson("<p>No markup</p>"), []);
});

test("forum, Q&A, profile, movie, course, math solver, employer rating and speakable markup are validated", () => {
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "DiscussionForumPosting", headline: "Hi", author: { name: "A" } },
      { "@type": "QAPage", mainEntity: { "@type": "Question", name: "Why?", answerCount: 1 } },
      { "@type": "ProfilePage", mainEntity: { "@type": "Person" } },
      { "@type": "Movie", name: "Film" },
      { "@type": "Course", name: "Standalone course info, retired" },
      {
        "@type": "ItemList",
        itemListElement: [{ "@type": "ListItem", position: 1, item: { "@type": "Course", name: "SEO 101" } }]
      },
      {
        "@type": ["MathSolver", "LearningResource"],
        url: "https://a.example/",
        usageInfo: "https://a.example/terms",
        potentialAction: { "@type": "SolveMathAction", target: "https://a.example/s?q={q}" }
      },
      { "@type": "EmployerAggregateRating", itemReviewed: { "@type": "Organization", name: "Acme" }, ratingValue: 4 },
      { "@type": "WebPage", speakable: { "@type": "SpeakableSpecification" } },
      { "@type": "Article", speakable: { url: "x" } }
    ]
  };
  const problems = structuredDataProblems([JSON.stringify(graph)]);
  assert.deepEqual(Object.fromEntries(problems.map((item) => [item.type, item.missing.join("|")])), {
    speakable: "cssSelector or xpath",
    SpeakableSpecification: "cssSelector or xpath",
    DiscussionForumPosting: "datePublished|text or image or video",
    QAPage: "mainEntity.acceptedAnswer or mainEntity.suggestedAnswer",
    ProfilePage: "mainEntity.name",
    Movie: "image",
    Course: "description",
    MathSolver: "potentialAction.mathExpression-input",
    EmployerAggregateRating: "ratingCount or reviewCount"
  });
  const good = {
    "@type": "QAPage",
    mainEntity: {
      "@type": "Question",
      name: "Why?",
      answerCount: 1,
      acceptedAnswer: { "@type": "Answer", text: "Because" }
    }
  };
  assert.deepEqual(structuredDataProblems([JSON.stringify(good)]), []);
});

test("large above-the-fold CSS background images are flagged once per site", () => {
  const pages = [
    {
      url: "https://a.example/",
      rendered: { backgroundImages: [{ url: "https://a.example/hero.jpg", width: 1200, height: 500 }] }
    },
    { url: "https://a.example/b", rendered: { backgroundImages: [] } }
  ];
  const findings = backgroundImageFindings({ pages });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].title, "Key images load only as CSS backgrounds");
  assert.match(findings[0].evidence, /^\/: \/hero\.jpg \(1200×500\)\.$/);
  assert.deepEqual(backgroundImageFindings({ pages: [pages[1]] }), []);
});
