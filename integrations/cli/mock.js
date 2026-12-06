const MOCK_AUDIT = "00000000-0000-4000-8000-000000000001";

const MOCK_SITES = {
  ok: true,
  mock: true,
  ready: true,
  sites: [
    {
      id: "00000000-0000-4000-8000-0000000000a1",
      host: "example.com",
      brand: { name: "Example", aliases: [], host: "example.com" },
      status: "active",
      latest: {
        id: "00000000-0000-4000-8000-0000000000b1",
        finishedAt: "2026-12-01T06:00:00.000Z",
        summary: {
          answers: 120,
          mentionRate: 42,
          citationRate: 18,
          lostCitations: [
            {
              source: "perplexity",
              prompt: "What is the best example tool?",
              replacedBy: ["rival.com"],
              withinNoise: true
            }
          ]
        }
      },
      moves: {
        mentionRate: { metric: "mentionRate", change: -3, margin: 9.1, withinNoise: true },
        citationRate: { metric: "citationRate", change: 2, margin: 6.4, withinNoise: true },
        share: { metric: "share", change: 1, margin: 7.2, withinNoise: true }
      }
    }
  ]
};

const ROUTES = [
  ["GET", /^\/v1\/ai-visibility\/sites$/, () => MOCK_SITES],
  [
    "POST",
    /^\/v1\/audits$/,
    () => ({
      ok: true,
      mock: true,
      audit_id: MOCK_AUDIT,
      audit: { audit_id: MOCK_AUDIT, status: "queued" },
      status_url: `/v1/audits/${MOCK_AUDIT}`
    })
  ],
  [
    "GET",
    /^\/v1\/audits\/[^/]+$/,
    () => ({
      ok: true,
      mock: true,
      audit: {
        audit_id: MOCK_AUDIT,
        status: "complete",
        report_url: `https://seofixkit.com/beta/reports/mock`,
        issues_url: `/v1/audits/${MOCK_AUDIT}/issues`
      }
    })
  ],
  [
    "GET",
    /^\/v1\/audits\/[^/]+\/issues$/,
    () => ({
      ok: true,
      mock: true,
      auditId: MOCK_AUDIT,
      reportId: "mock",
      total: 2,
      issues: [
        {
          id: "m1",
          severity: "warning",
          title: "Title is longer than 60 characters",
          page_url: "https://example.com/"
        },
        { id: "m2", severity: "notice", title: "Image is missing width and height", page_url: "https://example.com/" }
      ]
    })
  ]
];

export function mockFetch(input, init = {}) {
  const url = new URL(String(input));
  const method = String(init.method || "GET").toUpperCase();
  const route = ROUTES.find(([verb, pattern]) => verb === method && pattern.test(url.pathname));
  const body = route ? route[2](url) : { ok: true, mock: true, method, path: url.pathname };
  return Promise.resolve(
    new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })
  );
}
