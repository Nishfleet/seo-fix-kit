import { clip, plural, readCell } from "./columns.js";
import {
  REDIRECT_LIST,
  addressNotes,
  error,
  hostDoubt,
  info,
  isAbsoluteUrl,
  isPending,
  lines,
  meant,
  plain,
  result,
  slashed,
  warn
} from "./generators.js";

/** @typedef {import("./generators.js").ToolValues} ToolValues */
/** @typedef {import("./generators.js").ToolNote} ToolNote */

const UNSAFE_REDIRECT_CHARS = /[\s;{}"'<>`\\]/;
/** @param {string} to */
const safeRedirectTarget = (to) =>
  (to.startsWith("/") || isAbsoluteUrl(to)) && !to.startsWith("//") && !UNSAFE_REDIRECT_CHARS.test(to);

const PLACEHOLDER_ORIGIN = "http://site.invalid";
const PLATFORM_NAMES = { netlify: "Netlify", vercel: "Vercel", nextjs: "Next.js" };

/** @param {string} value */
const encodeNonAscii = (value) => value.replace(/[^\x00-\x7f]+/g, (run) => encodeURIComponent(run));
/** @param {string} value */
const upperEscapes = (value) => value.replace(/%[0-9a-f]{2}/gi, (escape) => escape.toUpperCase());
/** @param {string} value */
const encodedPart = (value) => upperEscapes(encodeNonAscii(value));
/** @param {string} value */
const decodedPart = (value) =>
  value.replace(/(%(?!2f)[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
/** @param {string} value */
const regexEscape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** @param {string} value */
const routePattern = (value) => value.replace(/[\\()[\]{}:*+?!]/g, "\\$&");

/** @param {string} value */
function splitQuery(value) {
  const at = value.indexOf("?");
  return at === -1 ? [value, ""] : [value.slice(0, at), value.slice(at + 1)];
}

/** @param {string} url @param {string} query */
function withQuery(url, query) {
  const hash = url.indexOf("#");
  return hash === -1 ? `${url}${query}` : `${url.slice(0, hash)}${query}${url.slice(hash)}`;
}

/** @param {unknown} text @param {unknown} [defaultStatus] */
export function parseRedirects(
  text,
  defaultStatus = "301",
  /** @type {ToolNote[]} */ notes = [],
  /** @type {ToolValues} */ values = {}
) {
  return lines(text, REDIRECT_LIST, notes, "rules", values).map((line) => {
    const apache = /^redirect(permanent|temp)?\s+(?:(30[1278]|permanent|temp)\s+)?(?=\/)/i.exec(line);
    const rest = line.slice(apache?.[0].length).replace(/\s*([-=]+>|→|\|)\s*(?=["'“]?(\/|https?:|30[1278]\b))/g, " ");
    let parts = rest.split(/\s+/);
    if (parts.length === 1) parts = rest.split(",");
    parts = parts.map((part) => plain(readCell(part.replace(/^[,;"'“”‘’]+|[,;"'“”‘’]+$/g, "")))).filter(Boolean);
    if (/^30[1278]$/.test(parts[0])) parts.push(/** @type {string} */ (parts.shift()));
    if (apache)
      parts.splice(2, 0, (apache[2] || apache[1] || "temp").replace(/permanent/i, "301").replace(/temp/i, "302"));
    const [from = "", to = "", typed, ...more] = parts;
    const known = /^30[1278]$/.test(typed ?? "");
    const extra = [...(typed && !known ? [typed] : []), ...more].join(" ");
    const typo = parts.some((part, index) => {
      const next = parts[index + 1];
      if (!/^https?:\/\//i.test(part)) return false;
      if (!isAbsoluteUrl(part)) return true;
      return (
        /^https?:\/\/[^/?#]+$/i.test(part) &&
        Boolean(next) &&
        !/^(\/|https?:|30[1278]$)/i.test(next) &&
        (next.startsWith(".") || hostDoubt(part))
      );
    });
    return { line, typo, from, to, status: known ? typed : String(defaultStatus), extra };
  });
}

/** @param {string} platform @param {{ from: string, to: string, status: string, line?: string, typo?: boolean, extra?: string }} rule */
function redirectRule(platform, rule) {
  const full = isAbsoluteUrl(rule.from) ? new URL(rule.from) : null;
  const from = full ? `${full.pathname}${full.search}` : rule.from;
  const [path, query] = splitQuery(from);
  let key = decodedPart(new URL(`${PLACEHOLDER_ORIGIN}${path.startsWith("/") ? path : "/"}`).pathname);
  if (platform === "nginx" || platform === "apache") key = key.replace(/\/{2,}/g, "/");
  if (platform === "netlify" || platform === "nextjs") key = key.replace(/(.)\/+$/, "$1");
  if (platform === "nextjs") key = key.toLowerCase();
  return {
    ...rule,
    from,
    host: full?.host ?? "",
    path,
    query: encodedPart(query),
    params: [...new URLSearchParams(query)],
    key
  };
}

/** @param {string} to @param {string} siteHost */
function localTarget(to, siteHost) {
  const absolute = isAbsoluteUrl(to);
  const url = new URL(absolute ? to : `${PLACEHOLDER_ORIGIN}${to}`, PLACEHOLDER_ORIGIN);
  const external = absolute && url.host !== siteHost;
  return { external, host: absolute ? url.host : "", path: url.pathname, query: url.search.slice(1) };
}

/** @param {string} platform @param {ReturnType<typeof redirectRule>} rule */
function unmatchable(platform, rule) {
  if (rule.path.includes("*"))
    return `“${clip(rule.from)}” uses a wildcard. This tool writes exact paths only, so list each old URL on its own line.`;
  if (platform === "netlify" && /\/:/.test(rule.path))
    return `“${clip(rule.from)}” has a part starting with “:”, which Netlify reads as a placeholder.`;
  if (!rule.query || !(platform in PLATFORM_NAMES)) return "";
  const keys = rule.params.map(([name]) => name);
  if (new Set(keys).size < keys.length || rule.params.some(([name, value]) => !name || !value))
    return `“${clip(rule.from)}” can’t be matched on ${PLATFORM_NAMES[/** @type {keyof typeof PLATFORM_NAMES} */ (platform)]}: each query parameter needs one name and one value.`;
  return "";
}

/** @param {string} platform @param {ReturnType<typeof redirectRule>} rule */
function lineProblem(platform, rule) {
  const line = /** @type {string} */ (rule.line);
  if (rule.typo) return `“${clip(line)}” has a typo in its domain.`;
  if (!rule.to) return `“${clip(rule.from || line)}” has no destination. Write: /old-page /new-page`;
  if (rule.extra || /,(\/|https?:)/.test(`${rule.from} ${rule.to}`))
    return `“${clip(line)}” has extra text${rule.extra && `: “${clip(rule.extra)}”`}. Write one per line: /old-page /new-page.`;
  if (
    !rule.from.startsWith("/") ||
    rule.from.startsWith("//") ||
    UNSAFE_REDIRECT_CHARS.test(rule.from) ||
    rule.from.includes("#")
  )
    return slashed(rule.from) === `/${rule.from}`
      ? `“${clip(rule.from)}” has no leading /. Write /${rule.from}.`
      : `“${clip(rule.from.includes("/") ? rule.from : line)}” must be a path like /old-page.${meant(rule.from)}`;
  if (!safeRedirectTarget(rule.to))
    return `“${clip(rule.to)}” must be a path like /new-page or an https:// address.${meant(rule.to)}`;
  return unmatchable(platform, rule);
}

/** @param {string[]} values */
const apart = (values) => {
  const shown = values.map(clip);
  return (new Set(shown).size < new Set(values).size ? values : shown).join(" → ");
};

/** @param {ToolValues} values */
export function redirects(values) {
  const platform = String(values.platform || "apache");
  /** @type {ToolNote[]} */
  const notes = [];
  const parsed = parseRedirects(values.rules, values.status || "301", notes, values);
  const rules = parsed.map((rule) => redirectRule(platform, rule));
  const siteHosts = [...new Set(rules.map((rule) => rule.host).filter(Boolean))];
  const siteHost = siteHosts.length === 1 ? siteHosts[0] : "";
  const keepsQuery = platform in PLATFORM_NAMES;
  /** @type {Map<string, ReturnType<typeof redirectRule>>} */
  const bySource = new Map();
  const extraSpellings = [];
  let rejected = 0;
  /** @type {string[]} */
  const written = [];
  for (const [index, rule] of rules.entries()) {
    let problem = lineProblem(platform, rule);
    const id = `${rule.key}?${rule.query}`;
    const first = bySource.get(id);
    const respelled =
      first && first.path !== rule.path && first.to === rule.to && first.status === rule.status && !problem;
    if (first && !respelled) problem ||= `${clip(rule.from)} is redirected twice. Only the first rule will run.`;
    if (problem) {
      notes.push(error(problem));
      rejected += 1;
      continue;
    }
    written.push(parsed[index].from, rule.to);
    if (respelled) extraSpellings.push(rule);
    else bySource.set(id, rule);
  }
  const usable = [...bySource.values()];

  /** @typedef {ReturnType<typeof redirectRule>} Rule */
  /** @param {Set<Rule>} dropped @param {Rule} rule @param {string} requested */
  const follow = (dropped, rule, requested) => {
    const target = localTarget(rule.to, rule.host || siteHost);
    if (target.external) return undefined;
    let query = target.query || requested;
    if (rule.query && !keepsQuery) query = target.query;
    else if (target.query && (platform === "vercel" || platform === "nextjs")) {
      const merged = new URLSearchParams(requested);
      for (const [name, value] of new URLSearchParams(target.query)) merged.set(name, value);
      query = merged.toString();
    }
    const key = redirectRule(platform, { from: target.path, to: "", status: "" }).key;
    const params = new URLSearchParams(query);
    const withSameQuery = usable.filter(
      (other) =>
        !dropped.has(other) &&
        other.key === key &&
        other.query &&
        (keepsQuery ? other.params.every(([name, value]) => params.get(name) === value) : other.query === query)
    );
    const plain = bySource.get(`${key}?`);
    const match =
      withSameQuery.sort((a, b) => b.params.length - a.params.length)[0] ??
      (plain && !dropped.has(plain) ? plain : undefined);
    if (!match) return undefined;
    if (keepsQuery) params.sort();
    return { rule: match, query: keepsQuery ? params.toString() : query };
  };
  /** @param {Set<Rule>} dropped @param {Rule} start */
  const walk = (dropped, start) => {
    const path = [start];
    const states = new Map([[`${usable.indexOf(start)}?${start.query}`, 0]]);
    let step = follow(dropped, start, start.query);
    while (step && path.length <= usable.length * 4) {
      const state = `${usable.indexOf(step.rule)}?${step.query}`;
      const seenAt = states.get(state);
      if (seenAt !== undefined) return { path, cycle: path.slice(seenAt) };
      states.set(state, path.length);
      path.push(step.rule);
      step = follow(dropped, step.rule, step.query);
    }
    return { path, cycle: step ? path : null };
  };
  /** @type {Set<Rule>} */
  const looping = new Set();
  /** @type {Set<Rule>} */
  const leadsToLoop = new Set();
  const dropped = () => new Set([...looping, ...leadsToLoop]);
  for (let found = true; found;) {
    found = false;
    const gone = dropped();
    const stuck = [];
    for (const start of usable.filter((rule) => !gone.has(rule))) {
      const { cycle } = walk(gone, start);
      if (!cycle) continue;
      stuck.push(start);
      if (cycle.some((rule) => looping.has(rule))) continue;
      found = true;
      const members = [...new Set(cycle)];
      members.forEach((member) => looping.add(member));
      const [first] = members;
      if (members.length === 1) {
        const why =
          keepsQuery && first.query
            ? " The platform keeps the query string, so the new address matches again."
            : /^(https?:)?\/\//.test(first.to)
              ? " These rules match the path only, so they can’t change http to https."
              : "";
        notes.push(error(`${clip(first.from)} redirects to itself.${why}`));
      } else
        notes.push(
          error(`Redirect loop: ${apart([...members, first].map((rule) => rule.from))}. Those rules are left out.`)
        );
    }
    for (const rule of stuck) if (!looping.has(rule)) leadsToLoop.add(rule);
  }
  const gone = dropped();
  for (const rule of usable) {
    if (looping.has(rule)) continue;
    if (leadsToLoop.has(rule)) {
      notes.push(error(`${clip(rule.from)} leads into a redirect loop, so it is left out.`));
      continue;
    }
    const { path: hops } = walk(gone, rule);
    const end = hops[hops.length - 1].to;
    if (hops.length > 1)
      notes.push(
        warn(`Chain: ${apart([...hops.map((hop) => hop.from), end])}. Point ${clip(rule.from)} straight at ${end}.`)
      );
  }
  notes.push(...addressNotes(written, false));
  const broken = (/** @type {Rule} */ rule) => gone.has(rule);
  const valid = [...usable, ...(platform === "netlify" ? extraSpellings : [])]
    .filter((rule) => !broken(bySource.get(`${rule.key}?${rule.query}`) ?? rule))
    .sort((a, b) => Number(!a.query) - Number(!b.query) || b.params.length - a.params.length);
  const left = rejected + looping.size + leadsToLoop.size;
  if (!rules.length && !isPending(notes)) notes.push(info("Add one redirect per line: /old-page /new-page"));
  if (left) notes.push(warn(`Left out ${plural(left, "line")} with errors, so the file holds only working rules.`));
  if (platform === "netlify") {
    if (valid.some((rule) => rule.query))
      notes.push(
        warn("Query string rules work on Netlify only. Cloudflare Pages can’t match them and skips those lines.")
      );
    if (valid.some((rule) => rule.to.startsWith("http://")))
      notes.push(warn("Cloudflare Pages skips http:// destinations. Use https:// there."));
  }
  const moved = valid.some((rule) => {
    const target = localTarget(rule.to, rule.host || siteHost);
    return target.external && usable.some((other) => other.path === target.path);
  });
  if (moved)
    notes.push(info("These rules match the path only, so put them on the old domain. On the new one they would loop."));
  else if (siteHosts.length)
    notes.push(info("These rules match the path only, so they apply to every domain the server answers."));

  let code;
  let filename;
  let language = "text";
  /** @param {ReturnType<typeof redirectRule>} rule */
  const routeRedirect = (rule) => {
    let path = encodedPart(rule.path);
    if (platform === "nextjs") path = path.replace(/(.)\/+$/, "$1");
    let destination = encodeNonAscii(rule.to).replace(/\$/g, "%24");
    const [, origin = "", rest] = /** @type {RegExpMatchArray} */ (
      destination.match(/^((?:https?:)?\/\/[^/?#]+)?(.*)$/)
    );
    destination =
      origin +
      rest.replace(/^[^?#]*|#.*$/g, (part) =>
        part.replace(/[:()*+]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
      );
    return {
      source: routePattern(path),
      ...(rule.query && {
        has: rule.params.map(([name, value]) => ({ type: "query", key: name, value: regexEscape(value) }))
      }),
      destination,
      statusCode: Number(rule.status)
    };
  };
  switch (platform) {
    case "nginx":
      code = valid
        .map((rule) => {
          let to = encodeNonAscii(rule.to).replace(/\$/g, "%24");
          if (rule.query) {
            const uri = `${encodedPart(rule.path)}?${rule.query}`;
            const test = uri.includes("$") ? `~ "^${regexEscape(uri)}$"` : `= "${uri}"`;
            return `if ($request_uri ${test}) { return ${rule.status} ${to}; }`;
          }
          if (!to.includes("?")) to = withQuery(to, "$is_args$args");
          let path = decodedPart(rule.path).replace(/\/{2,}/g, "/");
          if (/[\s"'{};\\]/.test(path)) path = `"${path.replace(/["\\]/g, "\\$&")}"`;
          return `location = ${path} { return ${rule.status} ${to}; }`;
        })
        .join("\n");
      filename = "redirects.nginx.conf";
      break;
    case "netlify":
      code = valid
        .map((rule) => {
          const [path, query] = splitQuery(rule.from);
          return [path, ...(query ? query.split("&") : []), rule.to, rule.status].join("  ");
        })
        .join("\n");
      filename = "_redirects";
      break;
    case "vercel":
      code = JSON.stringify({ redirects: valid.map(routeRedirect) }, null, 2);
      filename = "vercel.json";
      language = "json";
      break;
    case "nextjs":
      code = `// next.config.js\nmodule.exports = {\n  async redirects() {\n    return ${JSON.stringify(
        valid.map(routeRedirect),
        null,
        2
      ).replace(/\n/g, "\n    ")};\n  }\n};`;
      filename = "next.config.js";
      language = "javascript";
      break;
    default:
      code = `RewriteEngine On\n${valid
        .map((rule) => {
          const pattern = regexEscape(
            decodedPart(rule.path)
              .replace(/\/{2,}/g, "/")
              .replace(/^\//, "")
          ).replace(/[\s"]/g, (char) => `\\x{${char.charCodeAt(0).toString(16)}}`);
          let to = encodeNonAscii(rule.to);
          const flags = /[%#]/.test(to) ? ",NE" : "";
          to = to.replace(/[\\%$]/g, "\\$&");
          if (rule.query && !to.includes("?")) to = withQuery(to, "?");
          const condition = rule.query ? `RewriteCond %{QUERY_STRING} ^${regexEscape(rule.query)}$\n` : "";
          return `${condition}RewriteRule ^${pattern}$ ${to} [R=${rule.status},L${flags}]`;
        })
        .join("\n")}`;
      filename = ".htaccess";
  }
  return result({
    code,
    language,
    filename,
    notes,
    empty: !rules.length,
    unusable: Boolean(rules.length) && !valid.length
  });
}
