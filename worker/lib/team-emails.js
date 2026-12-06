import {
  emailButton,
  emailEyebrow,
  emailFootnote,
  emailHeading,
  emailList,
  emailSubheading,
  emailText
} from "../../shared/email-layout.js";
import { emailSender, sendWorkerEmail } from "./email.js";

const ROLE_WORDS = {
  admin: "manage teammates, connections and every report",
  editor: "run audits, assign problems and mark fixes",
  viewer: "read every report and its proof"
};

export function dueLabel(dueOn) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dueOn || ""))) return "";
  return new Date(`${dueOn}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC"
  });
}

const siteWords = (hosts = []) =>
  !hosts.length
    ? ""
    : hosts.length === 1
      ? ` on ${hosts[0]}`
      : hosts.length === 2
        ? ` on ${hosts[0]} and ${hosts[1]}`
        : ` on ${hosts[0]} and ${hosts.length - 1} other sites`;

export function teamInviteMessage({ ownerEmail, role = "editor", appOrigin, hosts = [] }) {
  const subject = `${ownerEmail} added you to their SEO Fix Kit workspace`;
  const lead = `You can now ${ROLE_WORDS[role] || ROLE_WORDS.editor}${siteWords(hosts)} in ${ownerEmail}'s workspace.`;
  const how =
    "Sign in with this email address. You land in the shared workspace, and the switcher at the top takes you back to your own.";
  const href = `${appOrigin}/beta`;
  const why = "You get this because a workspace owner added your email as a teammate.";
  const html = [
    emailEyebrow("Team invite"),
    emailHeading(subject),
    emailText(lead),
    emailText(how),
    emailButton(href, "Open the workspace"),
    emailFootnote(why)
  ].join("");
  const text = [subject, "", lead, "", how, "", `Open the workspace: ${href}`, "", why].join("\n");
  return { subject, html, text, preheader: lead, tag: "team-invite" };
}

export function teamAssignedMessage({ assignerEmail, items = [], reportId, appOrigin }) {
  const count = items.length;
  const subject =
    count === 1 ? `New problem assigned to you: ${items[0].title}` : `${count} problems assigned to you in SEO Fix Kit`;
  const lead = `${assignerEmail} assigned ${count === 1 ? "this problem" : "these problems"} to you.`;
  const lines = items.slice(0, 10).map((item) => {
    const due = dueLabel(item.dueOn);
    return `${item.title}${item.pageLabel ? ` (${item.pageLabel})` : ""}${due ? `, due ${due}` : ""}`;
  });
  const href = `${appOrigin}/beta/reports/${encodeURIComponent(reportId)}`;
  const why = "You get this when a teammate assigns you a problem.";
  const html = [
    emailEyebrow("Assigned to you"),
    emailHeading(subject),
    emailText(lead),
    ...lines.map((line) => emailText(line, { size: 14 })),
    emailButton(href, "Open the report"),
    emailFootnote(why)
  ].join("");
  const text = [subject, "", lead, "", ...lines, "", `Open the report: ${href}`, "", why].join("\n");
  return { subject, html, text, preheader: lead, tag: "team-assigned" };
}

const fixLine = (item) => `${item.title}${item.host ? ` on ${item.host}` : ""}`;

export function teamDueMessage({ overdue = [], today = [], tomorrow = [], appOrigin }) {
  const late = overdue.length;
  const soon = today.length + tomorrow.length;
  const subject = late
    ? `${late === 1 ? "1 fix is" : `${late} fixes are`} overdue${soon ? `, ${soon} due soon` : ""}`
    : today.length
      ? `${today.length === 1 ? "1 fix is" : `${today.length} fixes are`} due today`
      : `${tomorrow.length === 1 ? "1 fix is" : `${tomorrow.length} fixes are`} due tomorrow`;
  const lead = late
    ? "These fixes assigned to you are past their due date. Ship them or agree a new date with your team."
    : "A heads-up on the fixes assigned to you that are coming due.";
  const groups = [
    ["Overdue", overdue.map((item) => `${fixLine(item)}, due ${dueLabel(item.dueOn)}`), "bad", "!"],
    ["Due today", today.map(fixLine), "accent", "&bull;"],
    ["Due tomorrow", tomorrow.map(fixLine), "accent", "&bull;"]
  ].filter(([, lines]) => lines.length);
  const href = `${appOrigin}/beta/reports`;
  const why = "You get this once a day when a fix assigned to you is overdue or due soon.";
  const html = [
    emailEyebrow("My fixes", late ? "bad" : "accent"),
    emailHeading(subject),
    emailText(lead),
    ...groups.map(
      ([title, lines, tone, mark]) =>
        emailSubheading(title) + emailList(lines.slice(0, 15), { tone: /** @type {any} */ (tone), mark })
    ),
    emailButton(href, "Open my fixes"),
    emailFootnote(why)
  ].join("");
  const text = [
    subject,
    "",
    lead,
    ...groups.flatMap(([title, lines]) => ["", `${title}:`, ...lines.slice(0, 15).map((line) => `- ${line}`)]),
    "",
    `Open my fixes: ${href}`,
    "",
    why
  ].join("\n");
  return { subject, html, text, preheader: lead, tag: "team-due" };
}

export async function sendTeamEmail(env, to, message) {
  if (!env.EMAIL || !emailSender(env) || !to) return false;
  try {
    await sendWorkerEmail(env, { to, ...message });
    return true;
  } catch {
    return false;
  }
}

export function teamMentionMessage({ authorEmail, issueTitle, body, link }) {
  const subject = `${authorEmail} mentioned you on “${issueTitle}”`;
  const quote = String(body || "").slice(0, 600);
  const why = "You get this when a teammate mentions you in a comment.";
  const html = [
    emailEyebrow("Mentioned"),
    emailHeading(subject),
    emailText(quote, { tone: "muted" }),
    emailButton(link, "Reply in SEO Fix Kit"),
    emailFootnote(why)
  ].join("");
  const text = [subject, "", quote, "", `Reply: ${link}`, "", why].join("\n");
  return { subject, html, text, preheader: quote.slice(0, 120), tag: "team-mention" };
}

export function clientCommentMessage({ clientEmail, issueTitle, body, link }) {
  const subject = `Your client ${clientEmail} commented on “${issueTitle}”`;
  const quote = String(body || "").slice(0, 600);
  const why = "You get this when a client comments in your client portal.";
  const html = [
    emailEyebrow("Client comment"),
    emailHeading(subject),
    emailText(quote, { tone: "muted" }),
    emailButton(link, "Reply in SEO Fix Kit"),
    emailFootnote(why)
  ].join("");
  const text = [subject, "", quote, "", `Reply: ${link}`, "", why].join("\n");
  return { subject, html, text, preheader: quote.slice(0, 120), tag: "client-comment" };
}
