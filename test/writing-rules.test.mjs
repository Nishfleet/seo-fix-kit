import assert from "node:assert/strict";
import test from "node:test";
import { READABILITY, readability, syllables } from "../shared/readability.js";
import { MISSPELLINGS_BY_LANGUAGE } from "../shared/misspellings.js";
import { readingEase, writingFindings, writingSlips } from "../shared/writing-rules.js";

const PLAIN =
  "The shop sends your order fast. You can pay by card or bank. We ship to most places in two days. Returns are free for thirty days. Ask us if you need help with sizes. ".repeat(
    8
  );
const HARD =
  "Notwithstanding the aforementioned considerations, organisational stakeholders necessitate comprehensive operationalisation of multidimensional infrastructural capabilities across interdependent jurisdictions. ".repeat(
    14
  );
const page = (path, text, extra = {}) => ({
  url: `https://shop.example${path}`,
  status: 200,
  isHtml: true,
  rendered: { bodyText: text, wordCount: text.split(/\s+/).length, lang: "en", ...extra }
});

test("reading ease separates plain copy from dense copy and skips short text", () => {
  assert.ok(readingEase(PLAIN) > 70);
  assert.ok(readingEase(HARD) < 0);
  assert.equal(readingEase("Too short to score."), null);
});

test("writing slips catch common misspellings, doubled words and a before a vowel, but not one or user", () => {
  assert.deepEqual(
    writingSlips("We definately recieve the the order. Buy a apple, a one-time pass, a user guide, a hour."),
    ['"definately" (definitely)', '"recieve" (receive)', '"the the" (repeated word)', '"a apple" (an apple)']
  );
  assert.deepEqual(writingSlips(PLAIN), []);
  assert.deepEqual(writingSlips("Compared with SEOmator SEOmator lists tools. ONLY Only the report."), []);
});

test("writing findings only judge English pages with enough text", () => {
  const titles = writingFindings({
    pages: [page("/hard", HARD), page("/typo", `${PLAIN} We recieve orders daily.`), page("/de", HARD, { lang: "de" })]
  }).map((item) => item.title);
  assert.deepEqual(titles, ["Pages are hard to read", "Spelling and grammar slips"]);
  assert.deepEqual(writingFindings({ pages: [page("/ok", PLAIN), page("/short", "Hi there recieve")] }), []);
});

const SAMPLES = {
  de: [
    "Wir schicken Ihre Ware schnell. Sie zahlen mit Karte oder per Bank. Die Lieferung dauert zwei Tage. Rückgaben sind dreißig Tage frei. Fragen Sie uns, wenn Sie Hilfe brauchen. ",
    "Ungeachtet der vorgenannten Erwägungen erfordern organisationsübergreifende Interessengruppen eine umfassende Operationalisierung mehrdimensionaler infrastruktureller Leistungsfähigkeiten innerhalb voneinander abhängiger Zuständigkeitsbereiche. "
  ],
  es: [
    "Enviamos tu pedido rápido. Puedes pagar con tarjeta o banco. El envío tarda dos días. Las devoluciones son gratis un mes. Pregúntanos si necesitas ayuda con las tallas. ",
    "No obstante las consideraciones anteriormente mencionadas, las partes interesadas organizacionales requieren una operacionalización exhaustiva de capacidades infraestructurales multidimensionales en jurisdicciones interdependientes. "
  ],
  fr: [
    "Nous envoyons votre commande vite. Vous payez par carte ou par banque. La livraison prend deux jours. Les retours sont gratuits un mois. Demandez-nous si vous avez besoin d'aide. ",
    "Nonobstant les considérations susmentionnées, les parties prenantes organisationnelles nécessitent une opérationnalisation exhaustive des capacités infrastructurelles multidimensionnelles au sein de juridictions interdépendantes. "
  ],
  it: [
    "Spediamo il tuo ordine in fretta. Puoi pagare con carta o banca. La consegna dura due giorni. I resi sono gratis per un mese. Chiedi a noi se ti serve aiuto. ",
    "Nonostante le considerazioni precedentemente menzionate, le parti interessate organizzative necessitano di una operazionalizzazione esaustiva delle capacità infrastrutturali multidimensionali nelle giurisdizioni interdipendenti. "
  ],
  nl: [
    "Wij sturen je bestelling snel. Je betaalt met kaart of bank. De levering duurt twee dagen. Retouren zijn een maand gratis. Vraag het ons als je hulp nodig hebt. ",
    "Niettegenstaande de voornoemde overwegingen vereisen organisatorische belanghebbenden een alomvattende operationalisering van multidimensionale infrastructurele capaciteiten binnen onderling afhankelijke jurisdicties. "
  ],
  pt: [
    "Enviamos seu pedido rápido. Você paga com cartão ou banco. A entrega leva dois dias. As trocas são grátis por um mês. Fale com a gente se precisar de ajuda. ",
    "Não obstante as considerações anteriormente mencionadas, as partes interessadas organizacionais necessitam de uma operacionalização abrangente de capacidades infraestruturais multidimensionais em jurisdições interdependentes. "
  ]
};

test("each language is scored with its own readability formula", () => {
  for (const [lang, [plain, hard]] of Object.entries(SAMPLES)) {
    const easy = readability(plain.repeat(8), lang);
    const dense = readability(hard.repeat(14), lang);
    assert.equal(easy.formula, READABILITY[lang].name);
    assert.equal(easy.hard, false, `${lang} plain copy reads as plain`);
    assert.equal(dense.hard, true, `${lang} dense copy reads as hard`);
    assert.ok(easy.score - dense.score > 40, lang);
  }
  assert.deepEqual(
    ["Wasser", "aéroport", "città", "ijsje", "canción"].map((word, index) =>
      syllables(word, ["de", "fr", "it", "nl", "es"][index])
    ),
    [2, 3, 2, 2, 2]
  );
  assert.equal(syllables("commande", "fr"), 2, "a silent final e is not a syllable");
  assert.equal(readability(SAMPLES.de[0], "ja"), null);
});

test("hard pages and slips are found in German, French and the rest, never across a wrong lang attribute", () => {
  const de = (path, text, lang = "de") => page(path, text, { lang });
  const findings = writingFindings({
    pages: [
      de("/schwer", SAMPLES.de[1].repeat(14)),
      de("/tippfehler", `${SAMPLES.de[0].repeat(8)} Das ist warscheinlich seperat.`),
      page("/fr", `${SAMPLES.fr[0].repeat(8)} Notre dévellopement avance.`, { lang: "fr-FR" }),
      page("/mislabelled", SAMPLES.es[1].repeat(14), { lang: "de" })
    ]
  });
  const hard = findings.find((item) => item.title === "Pages are hard to read");
  assert.match(hard.evidence, /\/schwer \(Flesch-Amstad -\d+\)/);
  assert.doesNotMatch(hard.evidence, /mislabelled/);
  assert.match(hard.fix, /50\+ on Flesch-Amstad/);
  const slips = findings.find((item) => item.title === "Spelling and grammar slips");
  assert.match(slips.evidence, /"warscheinlich" \(wahrscheinlich\), "seperat" \(separat\)/);
  assert.match(slips.evidence, /"dévellopement" \(développement\)/);
  assert.deepEqual(writingSlips("nous nous sommes vus", "fr"), [], "doubled words are only flagged in English");
});

test("property: no misspelling list maps a word to itself or flags its own correction", () => {
  for (const [lang, list] of Object.entries(MISSPELLINGS_BY_LANGUAGE)) {
    for (const [wrong, right] of Object.entries(list)) {
      assert.notEqual(wrong, right, lang);
      assert.equal(list[right], undefined, `${lang}: ${right} is itself listed as a slip`);
    }
    assert.deepEqual(writingSlips(Object.values(list).join(" "), lang), [], lang);
  }
});
