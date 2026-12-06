import { emailButton, emailEyebrow, emailFootnote, emailHeading, emailText } from "../../shared/email-layout.js";
import { emailSender, sendWorkerEmail } from "./email.js";

const ROLE_WORDS = {
  admin: "manage teammates, connections and every report",
  editor: "run audits, assign problems and mark fixes",
  viewer: "read every report and its proof"
};

export function teamInviteMessage({ ownerEmail, role = "editor", appOrigin }) {
  const subject = `${ownerEmail} added you to their SEO Fix Kit workspace`;
  const lead = `You can now ${ROLE_WORDS[role] || ROLE_WORDS.editor} in ${ownerEmail}'s workspace.`;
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
  const lines = items.slice(0, 10).map((item) => `${item.title}${item.pageLabel ? ` (${item.pageLabel})` : ""}`);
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
