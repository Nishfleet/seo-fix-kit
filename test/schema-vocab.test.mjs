import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import VOCAB from "../shared/schema-vocab.json" with { type: "json" };
import {
  closestName,
  describeVocabProblem,
  schemaVocabFindings,
  schemaVocabProblems,
  typeAncestors
} from "../shared/schema-vocab-rules.js";
import { compactVocab } from "../server/schema-vocab.js";

const block = (value) => JSON.stringify({ "@context": "https://schema.org", ...value });
const described = (value) => schemaVocabProblems([block(value)]).map(describeVocabProblem);

test("misspelled types and properties are flagged with the closest Schema.org name", () => {
  assert.deepEqual(described({ "@type": "Organisation", name: "A", sameas: ["https://x.com/a"] }), [
    '"Organisation" isn\'t a Schema.org type (did you mean Organization?)',
    '"sameas" on Organisation isn\'t a Schema.org property (did you mean sameAs?)'
  ]);
  assert.deepEqual(described({ "@type": "Localbusiness", name: "A" }), [
    '"Localbusiness" isn\'t a Schema.org type (did you mean LocalBusiness?)'
  ]);
  assert.deepEqual(described({ "@type": "Article", headline: "h", priceCurrancy: "USD" }), [
    '"priceCurrancy" on Article isn\'t a Schema.org property (did you mean priceCurrency?)'
  ]);
});

test("replaced properties, properties on the wrong type and values of the wrong type are flagged", () => {
  assert.deepEqual(described({ "@type": "Place", map: "https://maps.example/a" }), [
    '"map" on Place is replaced by hasMap'
  ]);
  assert.deepEqual(described({ "@type": "Organization", priceRange: "$$" }), [
    '"priceRange" isn\'t a property of Organization'
  ]);
  assert.deepEqual(described({ "@type": "Article", author: { "@type": "Product", name: "z" } }), [
    '"author" on Article expects Organization or Person, not Product'
  ]);
});

test("valid markup, subtypes, Roles, enumerations, other vocabularies and prefixed names pass", () => {
  const valid = [
    {
      "@type": "Product",
      name: "x",
      offers: {
        "@type": "AggregateOffer",
        lowPrice: 1,
        priceCurrency: "USD",
        availability: "https://schema.org/InStock"
      },
      aggregateRating: { "@type": "AggregateRating", ratingValue: 4, reviewCount: 2 }
    },
    { "@type": "Restaurant", name: "x", priceRange: "$$", author: undefined },
    { "@type": "Article", author: { "@type": "Role", roleName: "editor", author: { "@type": "Person", name: "a" } } },
    { "@type": ["Product", "schema:Car"], "schema:name": "x", "http://example.com/ext": 1 },
    {
      "@type": "Quiz",
      hasPart: [
        {
          "@type": "Question",
          eduQuestionType: "Flashcard",
          text: "q",
          acceptedAnswer: { "@type": "Answer", text: "a" }
        }
      ]
    },
    { "@type": "Recipe", recipeInstructions: [{ "@type": "HowToStep", text: "a" }], video: { "@type": "VideoObject" } }
  ];
  for (const value of valid) assert.deepEqual(described(value), [], JSON.stringify(value));
  assert.deepEqual(
    schemaVocabProblems([JSON.stringify({ "@context": { "@vocab": "http://schema.org/" }, "@type": "Thing" })]),
    []
  );
  assert.deepEqual(schemaVocabProblems(["not json"]), []);
});

test("a block in another vocabulary is reported once and not checked against Schema.org", () => {
  const problems = schemaVocabProblems([
    JSON.stringify({ "@context": "https://example.com/ns", "@type": "Widget", colour: "red" })
  ]);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].kind, "context");
});

test("every known type and property passes, and every property's domain accepts it (property)", () => {
  const types = Object.keys(VOCAB.types).filter((type) => !VOCAB.dataTypes.includes(type));
  fc.assert(
    fc.property(fc.constantFrom(...types), (type) => {
      assert.deepEqual(
        schemaVocabProblems([block({ "@type": type, name: "x" })]).filter((p) => p.kind !== "domain"),
        []
      );
      assert.ok(typeAncestors(type).has(type));
    }),
    { numRuns: 300 }
  );
  const properties = Object.entries(VOCAB.properties).filter(([, [domain, , replaced]]) => domain && !replaced);
  fc.assert(
    fc.property(fc.constantFrom(...properties), ([name, [domain]]) => {
      const type = domain.split(",")[0];
      assert.deepEqual(schemaVocabProblems([block({ "@type": type, [name]: "x" })]), [], `${type}.${name}`);
    }),
    { numRuns: 300 }
  );
});

test("one changed letter in a known name is never accepted, and the original is suggested when it is closest", () => {
  const names = Object.keys(VOCAB.properties).filter((name) => name.length >= 8);
  fc.assert(
    fc.property(fc.constantFrom(...names), fc.nat(), (name, at) => {
      const index = at % name.length;
      const typo = `${name.slice(0, index)}${name[index] === "q" ? "z" : "q"}${name.slice(index + 1)}`;
      if (VOCAB.properties[typo]) return;
      const [problem] = schemaVocabProblems([block({ "@type": "Thing", [typo]: "x" })]);
      assert.equal(problem.kind, "property");
      assert.ok(problem.suggestion, `${typo} gets a suggestion`);
    }),
    { numRuns: 200 }
  );
  assert.equal(closestName("sameas", Object.keys(VOCAB.properties)), "sameAs");
  assert.equal(closestName("zzzzzzzzzz", Object.keys(VOCAB.properties)), "");
});

test("the site-wide finding groups each problem with the pages that have it", () => {
  const page = (path, value) => ({
    url: `https://s.example${path}`,
    finalUrl: `https://s.example${path}`,
    isHtml: true,
    static: { schemaJson: [block(value)] }
  });
  const [finding] = schemaVocabFindings({
    pages: [
      page("/", { "@type": "Organisation", name: "A" }),
      page("/a", { "@type": "Organisation", name: "A" }),
      page("/b", { "@type": "Organization", name: "A" })
    ]
  });
  assert.equal(finding.title, "Structured data uses names Schema.org doesn't recognise");
  assert.match(
    finding.evidence,
    /^1 problem on 2 pages: "Organisation" isn't a Schema.org type \(did you mean Organization\?\), on \/, \/a\.$/
  );
  assert.deepEqual(schemaVocabFindings({ pages: [page("/b", { "@type": "Organization", name: "A" })] }), []);
});

test("the vocabulary is compacted from the Schema.org release graph", () => {
  const vocab = compactVocab([
    { "@id": "schema:Thing", "@type": "rdfs:Class" },
    { "@id": "schema:Text", "@type": ["rdfs:Class", "schema:DataType"] },
    { "@id": "schema:Place", "@type": "rdfs:Class", "rdfs:subClassOf": { "@id": "schema:Thing" } },
    {
      "@id": "schema:map",
      "@type": "rdf:Property",
      "schema:domainIncludes": { "@id": "schema:Place" },
      "schema:rangeIncludes": { "@id": "schema:URL" },
      "schema:supersededBy": { "@id": "schema:hasMap" }
    },
    { "@id": "schema:InStock", "@type": "schema:ItemAvailability" },
    { "@id": "gs1:Thing", "@type": "rdfs:Class" }
  ]);
  assert.deepEqual(vocab.types, { Thing: "", Text: "", Place: "Thing" });
  assert.deepEqual(vocab.properties, { map: ["Place", "URL", "hasMap"] });
  assert.deepEqual(vocab.members, { InStock: "ItemAvailability" });
  assert.deepEqual(vocab.dataTypes, ["Text"]);
  assert.ok(VOCAB.release && Object.keys(VOCAB.types).length > 800 && Object.keys(VOCAB.properties).length > 1400);
});
