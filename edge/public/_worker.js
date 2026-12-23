/** @file Pages front door: hands every request to the seo-fix-kit Worker and streams its answer back. */

const LIVE_HOSTS = new Set(["seofixkit.com", "www.seofixkit.com"]);

export default {
  /** @param {Request} request @param {{ APP: { fetch: (request: Request) => Promise<Response> } }} env */
  async fetch(request, env) {
    const response = await env.APP.fetch(request);
    const marked = new Response(response.body, response);
    // Lets the cutover check tell a Pages answer from a direct Worker answer.
    marked.headers.set("x-front-door", "pages");
    if (!LIVE_HOSTS.has(new URL(request.url).hostname.toLowerCase())) marked.headers.set("x-robots-tag", "noindex, nofollow");
    return marked;
  }
};
