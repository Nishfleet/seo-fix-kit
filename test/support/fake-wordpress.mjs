export function fakeWordPress(SITE = "https://acme-widgets.example") {
  const posts = {
    11: { url: `${SITE}/`, title: "Home", fields: {} },
    12: {
      url: `${SITE}/about`,
      title: "About",
      fields: { description: "Old about text" },
      images: { [`${SITE}/img/team.jpg`]: null },
      content:
        '<!-- wp:paragraph --><p>We make steel widgets for <a href="/">every</a> workshop.</p><!-- /wp:paragraph -->'
    }
  };
  const RECEIVED = { uuid: "received-1", app_id: "2f6c3c9e-5b1a-4f0e-9a51-5e0f1c7a9d42", name: "SEO Fix Kit" };
  const appPasswords = [RECEIVED];
  const secrets = new Map([["received-1", "abcd efgh ijkl"]]);
  let minted = 0;
  const site = {
    notFound: { "/old-about-us": { hits: 4, last: "2026-12-05T00:00:00Z", referrer: "https://news.example/a" } },
    redirects: {},
    schema: ""
  };
  const calls = [];
  const auth = `Basic ${btoa("editor:abcd efgh ijkl")}`;
  const header = (password) => `Basic ${btoa(`editor:${password}`)}`;
  const signedInAs = (authorization) =>
    appPasswords.find((item) => secrets.has(item.uuid) && header(secrets.get(item.uuid)) === authorization);
  function postFor(url) {
    const clean = String(url).replace(/\/$/, "");
    return Object.entries(posts).find(([, post]) => post.url.replace(/\/$/, "") === clean);
  }
  function renderPage(post) {
    const f = post.fields;
    return `<!doctype html><html><head><title>${f.title || post.title} – Acme</title>${
      f.description ? `<meta name="description" content="${f.description.replace(/"/g, "&quot;")}">` : ""
    }${f.jsonLd ? `<script type="application/ld+json">${f.jsonLd}</script>` : ""}</head><body>${post.content || ""}${Object.entries(
      post.images || {}
    )
      .map(([src, alt]) => `<img src="${src}"${alt === null ? "" : ` alt="${alt}"`}>`)
      .join("")}</body></html>`;
  }
  async function handle(url, init = {}) {
    const parsed = new URL(url);
    const method = init.method || "GET";
    calls.push({ method, url: parsed.href, authorization: init.headers?.authorization || "" });
    const session = signedInAs(init.headers?.authorization);
    const authed = Boolean(session);
    if (parsed.pathname === "/" && method === "HEAD") {
      return new Response(null, { headers: { link: `<${SITE}/wp-json/>; rel="https://api.w.org/"` } });
    }
    if (site.indexNowKey && parsed.pathname === `/${site.indexNowKey}.txt`) return new Response(site.indexNowKey);
    if (parsed.pathname === "/wp-json/") {
      return Response.json({
        name: "Acme Widgets",
        home: SITE,
        namespaces: ["wp/v2", "seofixkit/v1"],
        authentication: {
          "application-passwords": { endpoints: { authorization: `${SITE}/wp-admin/authorize-application.php` } }
        }
      });
    }
    if (parsed.pathname.startsWith("/wp-json/") && !authed) {
      return Response.json({ code: "rest_not_logged_in", message: "Not logged in" }, { status: 401 });
    }
    if (parsed.pathname === "/wp-json/wp/v2/users/me") {
      return Response.json({ id: 2, capabilities: { edit_posts: true, edit_pages: true } });
    }
    if (parsed.pathname === "/wp-json/wp/v2/users/me/application-passwords" && method === "GET") {
      return Response.json(appPasswords);
    }
    if (parsed.pathname === "/wp-json/wp/v2/users/me/application-passwords/introspect" && method === "GET") {
      return Response.json(session);
    }
    if (parsed.pathname === "/wp-json/wp/v2/users/me/application-passwords" && method === "POST") {
      const body = JSON.parse(init.body);
      if (appPasswords.some((item) => item.name === body.name))
        return Response.json({ code: "application_password_duplicate_name" }, { status: 409 });
      minted += 1;
      const item = { uuid: `minted-${minted}`, app_id: body.app_id || "", name: body.name };
      appPasswords.push(item);
      secrets.set(item.uuid, `mint ${minted} wxyz`);
      return Response.json({ ...item, password: secrets.get(item.uuid) }, { status: 201 });
    }
    if (parsed.pathname.startsWith("/wp-json/wp/v2/users/me/application-passwords/") && method === "DELETE") {
      const uuid = parsed.pathname.split("/").pop();
      const at = appPasswords.findIndex((item) => item.uuid === uuid);
      if (at === -1) return Response.json({ code: "application_password_not_found" }, { status: 404 });
      appPasswords.splice(at, 1);
      secrets.delete(uuid);
      return Response.json({ deleted: true });
    }
    if (parsed.pathname === "/wp-json/seofixkit/v1/resolve") {
      const found = postFor(parsed.searchParams.get("url"));
      if (!found) return Response.json({ code: "seofixkit_not_found", message: "No post" }, { status: 404 });
      return Response.json({
        id: Number(found[0]),
        type: "page",
        title: found[1].title,
        editLink: `${SITE}/wp-admin/post.php?post=${found[0]}&action=edit`,
        seoPlugin: ""
      });
    }
    if (parsed.pathname === "/wp-json/seofixkit/v1/404s") {
      return Response.json({
        items: Object.entries(site.notFound).map(([path, entry]) => ({ path, ...entry }))
      });
    }
    if (parsed.pathname === "/wp-json/seofixkit/v1/redirects") {
      if (method === "POST") {
        for (const rule of JSON.parse(init.body).redirects) {
          if (!rule.to) delete site.redirects[rule.from];
          else if (new URL(rule.to).hostname !== new URL(SITE).hostname)
            return Response.json(
              { code: "seofixkit_bad_redirect", message: "Redirects must point to another page on this site." },
              { status: 400 }
            );
          else site.redirects[rule.from] = { to: rule.to, code: rule.code === 302 ? 302 : 301 };
          delete site.notFound[rule.from];
        }
      }
      return Response.json({
        redirects: Object.entries(site.redirects).map(([from, rule]) => ({ from, ...rule }))
      });
    }
    if (parsed.pathname === "/wp-json/seofixkit/v1/site-settings") {
      if (method === "POST") {
        const body = JSON.parse(init.body);
        if ("robotsTxt" in body) site.robotsTxt = body.robotsTxt || "";
        if ("crawlCleanup" in body) site.crawlCleanup = body.crawlCleanup || [];
        if ("autoRedirects" in body) site.autoRedirects = Boolean(body.autoRedirects);
        if ("indexNowKey" in body) site.indexNowKey = body.indexNowKey || "";
        if ("contentSignal" in body) site.contentSignal = body.contentSignal || "";
        if ("dashboardUrl" in body)
          site.dashboard = body.dashboardUrl
            ? { url: body.dashboardUrl, token: body.dashboardToken, connection: body.dashboardConnection }
            : null;
        if ("ga4Id" in body) site.ga4Id = body.ga4Id || "";
      }
      return Response.json({
        robotsTxt: site.robotsTxt || "",
        crawlCleanup: site.crawlCleanup || [],
        physicalRobots: Boolean(site.physicalRobots),
        autoRedirects: site.autoRedirects !== false,
        indexNowKey: site.indexNowKey || "",
        contentSignal: site.contentSignal || "",
        dashboard: Boolean(site.dashboard),
        ga4Id: site.ga4Id || "",
        ga4Elsewhere: false
      });
    }
    if (parsed.pathname === "/wp-json/seofixkit/v1/site-schema") {
      if (method === "POST") site.schema = JSON.parse(init.body).jsonLd;
      return Response.json({ jsonLd: site.schema });
    }
    if (parsed.pathname === "/wp-json/seofixkit/v1/fields" && method === "GET") {
      const post = posts[parsed.searchParams.get("id")];
      const alts = parsed.searchParams.getAll("alts[]").map((src) => ({
        src,
        found: Object.hasOwn(post.images || {}, src),
        alt: post.images?.[src] ?? null
      }));
      return Response.json({ id: 0, fields: post.fields, ...(alts.length ? { alts } : {}) });
    }
    if (parsed.pathname === "/wp-json/seofixkit/v1/fields" && method === "POST") {
      const body = JSON.parse(init.body);
      const post = posts[body.id];
      for (const [key, value] of Object.entries(body.fields)) {
        if (key.startsWith("alt:")) {
          post.images[key.slice(4)] = value;
          continue;
        }
        if (value === null || value === "") delete post.fields[key];
        else post.fields[key] = value;
      }
      return Response.json({ id: body.id, fields: post.fields });
    }
    if (parsed.pathname === "/wp-json/wp/v2/types/page")
      return Response.json({ rest_base: "pages", rest_namespace: "wp/v2" });
    const core = parsed.pathname.match(/^\/wp-json\/wp\/v2\/pages\/(\d+)$/);
    if (core && authed) {
      const post = posts[core[1]];
      if (method === "POST") post.content = JSON.parse(init.body).content;
      return Response.json({ content: { raw: post.content || "" } });
    }
    const page = postFor(`${parsed.origin}${parsed.pathname}`);
    if (page && method === "GET")
      return new Response(renderPage(page[1]), { headers: { "content-type": "text/html" } });
    return new Response("not found", { status: 404 });
  }
  return {
    posts,
    calls,
    appPasswords,
    handle,
    auth,
    site,
    header,
    passwordOf: (uuid) => secrets.get(uuid) || "",
    get liveAuth() {
      return appPasswords.filter((item) => secrets.has(item.uuid)).map((item) => header(secrets.get(item.uuid)));
    }
  };
}
