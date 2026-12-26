import { CHANGELOG } from "../../shared/acquisition-pages.js";
import { dodoAgencyAnnualProductId, dodoMonitoringAnnualProductId } from "../../shared/dodo.js";
import { escapeHtml } from "../../shared/html.js";
import { INTEGRATIONS, integrationAsServed } from "../../shared/integrations-catalog.js";
import { readyIntegrations } from "../lib/integration-ready.js";
import { adminAccessStatus, adminDeniedJson, betaAccessStatus, logAdminAction } from "../lib/auth.js";
import { jsonNoStore, secureHeaders } from "../lib/http.js";
import { isSafeUuid } from "../lib/text.js";
import { body, parseJsonBody, text, z } from "../lib/validation.js";
import { publicProductPageHtml } from "./pages.js";

/** @typedef {Awaited<ReturnType<typeof roadmapItems>>[number]} RoadmapRow */
/** @typedef {{ id?: string, title: string, status: string, link?: { href: string, label?: string }, changelogDate?: string, summary?: string, votes?: number, voted?: boolean }} RoadmapItem */

export const ROADMAP_COLUMNS = [
  { status: "planned", label: "Planned", empty: "Nothing planned is listed yet." },
  { status: "in_progress", label: "In progress", empty: "Nothing is being built right now." },
  { status: "shipped", label: "Shipped", empty: "Shipped items appear here with a link to the changelog." }
];
const STATUSES = ROADMAP_COLUMNS.map((column) => column.status);

const statusField = () => z.enum(STATUSES, { error: "Choose planned, in_progress or shipped." });
const dateField = () =>
  z
    .string()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, { error: "Use a changelog date like 2026-12-05, or leave it empty." })
    .optional();
const CreateItemBody = body({
  title: text(120),
  summary: text(400),
  status: statusField().default("planned"),
  changelogDate: dateField()
});
const UpdateItemBody = body({
  title: text(120).optional(),
  summary: text(400).optional(),
  status: statusField().optional(),
  changelogDate: dateField()
});

/** @param {Env} env */
async function roadmapItems(env, ownerEmail = "") {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT i.id, i.title, i.summary, i.status, i.changelog_date, i.shipped_at, i.updated_at,
       (SELECT COUNT(*) FROM roadmap_votes v WHERE v.item_id = i.id) AS votes,
       EXISTS (SELECT 1 FROM roadmap_votes v WHERE v.item_id = i.id AND v.owner_email = ?) AS voted
      FROM roadmap_items i
      ORDER BY CASE i.status WHEN 'shipped' THEN 1 ELSE 0 END, votes DESC, i.updated_at DESC
      LIMIT 300`
  )
    .bind(ownerEmail)
    .all();
  return results.map((row) => ({
    id: row.id,
    title: row.title,
    summary: row.summary,
    status: row.status,
    changelogDate: row.changelog_date || "",
    shippedAt: row.shipped_at || "",
    votes: Number(row.votes || 0),
    voted: Boolean(row.voted)
  }));
}

const SHIPPED_RELEASES = 3;

/** @param {string} date */
const releaseDate = (date) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  });

/** @param {Record<string, any>} env what the product itself says is next: integrations the catalog marks as built
 * but not live, yearly billing until its Dodo products exist, and the latest changelog releases. These fill any
 * column the team hasn't filled in the admin, and can't be voted on.
 */
export function roadmapFromProduct(env = {}) {
  const ready = readyIntegrations(env);
  const integrations = INTEGRATIONS.map((item) => integrationAsServed(item, ready))
    .filter((item) => item.status === "soon")
    .map((item) => {
      const first = String(item.steps?.[0] || "").split(/(?<=\.)\s/)[0];
      const stage = /\b(built|waiting|review)\b/i.test(first) ? ` ${first}` : "";
      return {
        title: `${item.name} integration`,
        summary: `${item.summary}${stage}`,
        status: stage ? "in_progress" : "planned",
        link: { href: `/integrations/${item.slug}`, label: "See where it stands" }
      };
    });
  const yearly = !dodoMonitoringAnnualProductId(env) && !dodoAgencyAnnualProductId(env);
  return [
    ...integrations,
    ...(yearly
      ? [
          {
            title: "Yearly billing",
            summary:
              "Pay for Pro or Agency Workspace once a year. A Pay yearly box appears when you upgrade, and we email you before each yearly renewal.",
            status: "planned",
            link: { href: "/docs/billing", label: "How billing works" }
          }
        ]
      : []),
    ...CHANGELOG.slice(0, SHIPPED_RELEASES).map((release) => ({
      title: `Released ${releaseDate(release.date)}`,
      summary: `${release.items.length} ${release.items.length === 1 ? "change" : "changes"}, including: ${release.items[0]}`,
      status: "shipped",
      changelogDate: release.date
    }))
  ];
}

/** @param {any[]} items the team's own items come first; product items fill only the columns those leave empty. */
export function withProductRoadmap(items, env = {}) {
  const filled = new Set(items.map((item) => item.status));
  return [...items, ...roadmapFromProduct(env).filter((item) => !filled.has(item.status))];
}

/** @param {string} origin
 * @param {RoadmapItem} item
 * @param {boolean} signedIn */
function itemHtml(origin, item, signedIn) {
  if (!item.id) {
    const href = item.link ? `${origin}${item.link.href}` : `${origin}/changelog#${escapeHtml(item.changelogDate)}`;
    return `<li class="roadmap-item">
            <h3>${escapeHtml(item.title)}</h3>
            <p>${escapeHtml(item.summary)}</p>
            <a href="${href}">${escapeHtml(item.link?.label || "Read the changelog")}</a>
          </li>`;
  }
  const votes = `${item.votes} ${item.votes === 1 ? "vote" : "votes"}`;
  let action = `<span class="roadmap-votes">${votes}</span>`;
  if (item.status === "shipped") {
    action = `<a href="${origin}/changelog${item.changelogDate ? `#${escapeHtml(item.changelogDate)}` : ""}">Read the changelog</a>`;
  } else if (signedIn) {
    action = `<form method="post" action="${origin}/roadmap/${escapeHtml(item.id)}/vote">
              <button class="roadmap-vote${item.voted ? " voted" : ""}" type="submit" aria-pressed="${item.voted}">${item.voted ? "Voted" : "Vote"} · ${votes}</button>
            </form>`;
  }
  return `<li class="roadmap-item" id="item-${escapeHtml(item.id)}">
            <h3>${escapeHtml(item.title)}</h3>${item.summary ? `\n            <p>${escapeHtml(item.summary)}</p>` : ""}
            ${action}
          </li>`;
}

const SHOWN_PER_COLUMN = 4;

/** @param {string} origin
 * @param {RoadmapItem[]} items */
export function roadmapHtml(origin, items, { signedIn = false, newLook = false } = {}) {
  const columns = ROADMAP_COLUMNS.map((column) => {
    const entries = items.filter((/** @type {RoadmapItem} */ item) => item.status === column.status);
    const folded = newLook && entries.length > SHOWN_PER_COLUMN;
    /** @param {RoadmapItem} item
     * @param {number} index */
    const itemMarkup = (item, index) => {
      const html = itemHtml(origin, item, signedIn);
      return folded && index >= SHOWN_PER_COLUMN
        ? html.replace(/^<li class="roadmap-item"[^>]*/, "$& data-fold")
        : html;
    };
    return `
        <section class="roadmap-column" aria-labelledby="roadmap-${column.status}">
          <h2 id="roadmap-${column.status}">${column.label}<span>${entries.length}</span></h2>
          ${
            entries.length
              ? `<ul class="roadmap-list">
          ${entries.map(itemMarkup).join("\n          ")}
          </ul>`
              : `<p class="roadmap-empty">${column.empty}</p>`
          }
        ${folded ? `<button type="button" class="roadmap-more">Show all ${entries.length}</button>` : ""}</section>`;
  }).join("");
  const html = publicProductPageHtml({
    origin,
    path: "/roadmap",
    title: "Product roadmap: what we are building next",
    description:
      "What SEO Fix Kit is planning, building and has shipped. Signed-in customers vote on what comes next and hear when it ships.",
    eyebrow: "Roadmap",
    heading: "The SEO Fix Kit roadmap: what we’re building next.",
    lead: signedIn
      ? "The SEO Fix Kit roadmap lists what is planned, in progress and shipped. Vote for what matters to you: one vote per item, and we email you when it ships."
      : "The SEO Fix Kit roadmap lists what is planned, in progress and shipped. Sign in to vote for what matters to you, and we email voters when an item ships.",
    body: `
      <div class="roadmap">${columns}
      </div>
      <section class="band">
        <h2>How the roadmap works</h2>
        <p>The roadmap shows what SEO Fix Kit is planning, what is being built now and what shipped recently. Customers vote on planned items, and the most-voted items move up. Each item says what it changes for you, not how it is built.</p>
        <p>When an item ships, it moves to the changelog with the date, and everyone who voted for it gets an email. Items can move back to planned if testing finds a problem, because nothing ships until a fresh audit proves it works on real sites.</p>
      </section>
      <section class="band">
        <h2>Something missing?</h2>
        <p>${signedIn ? "" : `<a href="${origin}/beta">Sign in</a> to vote. `}Ask for it in the chat or email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>. Everything that has already shipped is on the <a href="${origin}/changelog">changelog</a>.</p>
      </section>`,
    extraStyle: `
      .roadmap { display: grid; gap: 16px; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 0 0 40px; }
      .roadmap-column { align-content: start; background: var(--surface-sunken); border: 1px solid var(--line); border-radius: var(--radius-xl); display: grid; gap: 12px; min-width: 0; padding: 18px; }
      .roadmap-column h2 { align-items: center; display: flex; font-size: 17px; gap: 8px; justify-content: space-between; margin: 0; }
      .roadmap-column h2 span { color: var(--ink-muted); font-size: 13px; font-weight: 600; }
      .roadmap-list { display: grid; gap: 10px; list-style: none; margin: 0; padding: 0; }
      .roadmap-item { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); display: grid; gap: 8px; padding: 16px; }
      .roadmap-item h3 { color: var(--ink); font-size: 16px; margin: 0; }
      .roadmap-item p { font-size: 14px; margin: 0; }
      .roadmap-item form { margin: 0; }
      .roadmap-votes { color: var(--ink-muted); font-size: 13px; }
      .roadmap-vote { background: var(--surface); border: 1px solid var(--line-accent); border-radius: 999px; color: var(--ink); cursor: pointer; font: inherit; font-size: 13px; font-weight: 600; min-height: 36px; padding: 0 14px; }
      .roadmap-vote:hover { background: var(--accent-surface); }
      .roadmap-vote.voted { background: var(--accent); border-color: var(--accent); color: var(--surface); }
      .roadmap-empty { color: var(--ink-muted); font-size: 14px; margin: 0; }
      @media (max-width: 860px) { .roadmap { grid-template-columns: 1fr; } }`
  });
  return html;
}

/** @param {string} html */
const htmlResponse = (html) =>
  new Response(html, {
    headers: secureHeaders({ "cache-control": "private, no-store", "content-type": "text/html; charset=utf-8" })
  });

/** @param {Request} request
 * @param {Env} env */
async function signedInEmail(request, env) {
  const access = await betaAccessStatus(request, env).catch(() => ({ ok: false }));
  return access.ok ? access.ownerEmail : "";
}

/** @param {Request} request
 * @param {Env} env
 * @param {{ newLook?: boolean }} [look] */
export async function showRoadmap(request, env, look = {}) {
  const origin = new URL(request.url).origin;
  const ownerEmail = await signedInEmail(request, env);
  const items = await roadmapItems(env, ownerEmail).catch(() => []);
  return htmlResponse(
    roadmapHtml(origin, withProductRoadmap(items, env), { signedIn: Boolean(ownerEmail), newLook: look.newLook })
  );
}

/** @param {string} location */
const redirect = (location) => new Response(null, { status: 303, headers: secureHeaders({ location }) });

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function voteRoadmap(request, env, params) {
  const origin = new URL(request.url).origin;
  const ownerEmail = await signedInEmail(request, env);
  if (!ownerEmail) return redirect(`${origin}/beta`);
  const id = String(params?.id || "");
  if (!isSafeUuid(id)) return redirect(`${origin}/roadmap`);
  const item = await env.WAITLIST_DB.prepare(`SELECT status FROM roadmap_items WHERE id = ?`).bind(id).first();
  if (item && item.status !== "shipped") {
    const added = await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO roadmap_votes (item_id, owner_email, created_at) VALUES (?, ?, ?)`
    )
      .bind(id, ownerEmail, new Date().toISOString())
      .run();
    if (!added.meta.changes) {
      await env.WAITLIST_DB.prepare(`DELETE FROM roadmap_votes WHERE item_id = ? AND owner_email = ?`)
        .bind(id, ownerEmail)
        .run();
    }
  }
  return redirect(`${origin}/roadmap#item-${id}`);
}

/** @param {Request} request
 * @param {Env} env */
export async function listRoadmapAdmin(request, env) {
  const admin = await adminAccessStatus(request, env, "view-roadmap");
  if (!admin.ok) return adminDeniedJson(admin);
  return jsonNoStore({ ok: true, items: await roadmapItems(env) });
}

/** @param {Request} request
 * @param {Env} env */
export async function createRoadmapItem(request, env) {
  const admin = await adminAccessStatus(request, env, "create-roadmap-item");
  if (!admin.ok) return adminDeniedJson(admin);
  const parsed = await parseJsonBody(request, CreateItemBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const { title, summary, status, changelogDate = "" } = parsed.data;
  if (!title) return jsonNoStore({ error: "Give the item a title." }, 400);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO roadmap_items (id, title, summary, status, changelog_date, created_at, updated_at, shipped_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, title, summary, status, changelogDate, now, now, status === "shipped" ? now : null)
    .run();
  await logAdminAction(request, env, "create-roadmap-item", true, admin.actorEmail, id);
  return jsonNoStore({ ok: true, id });
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function updateRoadmapItem(request, env, params) {
  const admin = await adminAccessStatus(request, env, "update-roadmap-item");
  if (!admin.ok) return adminDeniedJson(admin);
  const parsed = await parseJsonBody(request, UpdateItemBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const id = String(params?.id || "");
  const { title, summary, status, changelogDate } = parsed.data;
  const now = new Date().toISOString();
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE roadmap_items SET title = COALESCE(NULLIF(?1, ''), title), summary = COALESCE(?2, summary),
       changelog_date = COALESCE(?3, changelog_date), status = COALESCE(?4, status), updated_at = ?5,
       shipped_at = CASE WHEN ?4 = 'shipped' AND status <> 'shipped' THEN ?5
         WHEN ?4 IS NOT NULL AND ?4 <> 'shipped' THEN NULL ELSE shipped_at END
      WHERE id = ?6`
  )
    .bind(title ?? null, summary ?? null, changelogDate ?? null, status ?? null, now, id)
    .run();
  await logAdminAction(request, env, "update-roadmap-item", Boolean(result.meta.changes), admin.actorEmail, id);
  if (!result.meta.changes) return jsonNoStore({ error: "That roadmap item no longer exists." }, 404);
  return jsonNoStore({ ok: true });
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function deleteRoadmapItem(request, env, params) {
  const admin = await adminAccessStatus(request, env, "delete-roadmap-item");
  if (!admin.ok) return adminDeniedJson(admin);
  const id = String(params?.id || "");
  const [, removed] = await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(`DELETE FROM roadmap_votes WHERE item_id = ?`).bind(id),
    env.WAITLIST_DB.prepare(`DELETE FROM roadmap_items WHERE id = ?`).bind(id)
  ]);
  await logAdminAction(request, env, "delete-roadmap-item", Boolean(removed.meta.changes), admin.actorEmail, id);
  if (!removed.meta.changes) return jsonNoStore({ error: "That roadmap item no longer exists." }, 404);
  return jsonNoStore({ ok: true });
}
