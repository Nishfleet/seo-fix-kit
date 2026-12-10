export const MAX_COMMENT_LENGTH = 2000;

const MENTION = /(^|[\s(])@([^\s@<>()]+@[^\s@<>(),;:!?]+\.[A-Za-z]{2,})/gu;

export function cleanCommentBody(value) {
  return String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_COMMENT_LENGTH);
}

export function mentionedEmails(body, people = []) {
  const allowed = new Map(people.map((person) => [String(person).toLowerCase(), String(person).toLowerCase()]));
  const found = [];
  for (const match of String(body ?? "").matchAll(MENTION)) {
    const email = match[2].replace(/[.,;:!?]+$/, "").toLowerCase();
    if (allowed.has(email) && !found.includes(email)) found.push(email);
  }
  return found;
}

export function commentParts(body, people = {}) {
  const parts = [];
  let last = 0;
  const text = String(body ?? "");
  for (const match of text.matchAll(MENTION)) {
    const email = match[2].replace(/[.,;:!?]+$/, "");
    const start = match.index + match[1].length;
    const key = email.toLowerCase();
    if (!Object.hasOwn(people, key)) continue;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ mention: key, text: `@${people[key] || email}` });
    last = start + 1 + email.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

export function withPortalDiscussion(html, section) {
  const at = String(html).lastIndexOf("<footer");
  return at === -1
    ? String(html).replace("</body>", `${section}</body>`)
    : `${html.slice(0, at)}${section}${html.slice(at)}`;
}

export function portalDiscussionHtml({
  comments = [],
  issues = [],
  action = "",
  csrf = "",
  agencyName = "Your agency",
  escape
}) {
  const titles = new Map(issues.map((issue) => [issue.id, issue.title]));
  const byIssue = new Map();
  for (const comment of comments) {
    if (!titles.has(comment.issueId)) continue;
    byIssue.set(comment.issueId, [...(byIssue.get(comment.issueId) || []), comment]);
  }
  const threads = [...byIssue.entries()]
    .map(
      ([issueId, items]) =>
        `<article class="portal-thread"><h3>${escape(titles.get(issueId))}</h3><ol>${items
          .map(
            (item) =>
              `<li class="${item.authorKind === "client" ? "from-client" : "from-team"}"><p class="portal-comment-meta"><strong>${escape(
                item.authorKind === "client" ? "You" : agencyName
              )}</strong> · <time datetime="${escape(item.createdAt)}">${escape(String(item.createdAt).slice(0, 10))}</time></p><p>${escape(item.body)}</p></li>`
          )
          .join("")}</ol></article>`
    )
    .join("");
  const options = issues
    .slice(0, 100)
    .map((issue) => `<option value="${escape(issue.id)}">${escape(issue.title)}</option>`)
    .join("");
  return `
        <section class="section portal-discussion print-hidden" id="discussion">
          <style>
            .portal-discussion .portal-thread { border-top: 1px solid var(--line); padding: 16px 0; }
            .portal-discussion .portal-thread h3 { font-size: 16px; margin: 0 0 10px; }
            .portal-discussion ol { display: grid; gap: 10px; list-style: none; margin: 0; padding: 0; }
            .portal-discussion li { background: var(--soft); border-radius: 8px; padding: 12px 14px; }
            .portal-discussion li.from-client { box-shadow: inset 3px 0 0 var(--brand); }
            .portal-discussion li p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
            .portal-discussion .portal-comment-meta { color: var(--muted); font-size: 13px; margin-bottom: 4px; }
            .portal-comment-form { display: grid; gap: 10px; margin-top: 18px; }
            .portal-comment-form label { color: var(--muted); display: grid; font-size: 13px; font-weight: 700; gap: 6px; }
            .portal-comment-form select, .portal-comment-form textarea { border: 1px solid var(--line); border-radius: 6px; font: inherit; padding: 10px 12px; width: 100%; }
            .portal-comment-form textarea { min-height: 96px; resize: vertical; }
            .portal-comment-form button { justify-self: start; }
          </style>
          <div class="section-title">
            <p class="eyebrow">Discussion</p>
            <h2>Questions and notes</h2>
          </div>
          ${threads || `<p class="muted">No comments yet. Ask ${escape(agencyName)} anything about a problem below.</p>`}
          ${
            options
              ? `<form class="portal-comment-form" method="post" action="${escape(action)}">
            <input type="hidden" name="csrf" value="${escape(csrf)}" />
            <label>Problem<select name="issueId" required>${options}</select></label>
            <label>Comment<textarea name="body" maxlength="${MAX_COMMENT_LENGTH}" required></textarea></label>
            <button type="submit">Send to ${escape(agencyName)}</button>
          </form>`
              : ""
          }
        </section>`;
}
