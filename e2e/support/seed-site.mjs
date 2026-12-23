/**
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {string} email
 * @param {string} host
 * @param {number[]} scores one report per score, a week apart, the last one yesterday
 * @param {object} [last] extra fields for the newest report
 */
export async function seedSite(request, email, host, scores = [], last = {}) {
  await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  for (const [index, score] of scores.entries()) {
    const daysAgo = (scores.length - 1 - index) * 7 + 1;
    await request.post("/__e2e/reports", {
      data: {
        ownerEmail: email,
        score,
        daysAgo,
        reportUrl: `https://${host}/`,
        ...(index === scores.length - 1 ? last : {})
      }
    });
  }
}
