/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {{ kind: string, label: string, impact: string, rotate: string, pattern: RegExp, group?: number, context?: RegExp, contextAlso?: RegExp, alsoWhen?: { pattern: RegExp, context: RegExp } }} SecretRule */
/** @typedef {ReturnType<typeof scanForSecrets>[number]} SecretHit */

import { forCount } from "./for-count.js";

export const JS_SCAN_MAX_SCRIPTS = 15;
export const JS_MAP_MAX_PROBES = 6;

/** @param {string} text @param {number} index @param {RegExp} pattern @param {number} [span] */
const near = (text, index, pattern, span = 400) => pattern.test(text.slice(Math.max(0, index - span), index + span));

/** @type {SecretRule[]} */
const SECRET_RULES = [
  {
    kind: "stripe-live",
    label: "Stripe live secret key",
    impact: "anyone can charge cards, issue refunds and read customer data on your Stripe account",
    rotate: "Roll the key in the Stripe dashboard (Developers > API keys)",
    pattern: /\b[sr]k_live_[0-9a-zA-Z]{20,}\b/g
  },
  {
    kind: "anthropic",
    label: "Anthropic API key",
    impact: "anyone can run Claude on your bill",
    rotate: "Delete the key in the Claude Console (Settings > API keys) and make a new one",
    pattern: /\bsk-ant-(?:api|admin)\d{2}-[A-Za-z0-9_-]{80,}/g
  },
  {
    kind: "openai",
    label: "OpenAI API key",
    impact: "anyone can run OpenAI models on your bill",
    rotate: "Revoke the key on the OpenAI platform (API keys) and make a new one",
    pattern:
      /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}T3BlbkFJ[A-Za-z0-9_-]{20,}|\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{60,}/g
  },
  {
    kind: "google-ai",
    label: "Google AI (Gemini) API key",
    impact: "anyone can call Gemini on your Google Cloud bill",
    rotate: "Delete the key in Google AI Studio or Google Cloud (APIs & Services > Credentials)",
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    context: /generativelanguage\.googleapis|gemini|google[-_ ]?genai|GoogleGenerativeAI|aistudio/i
  },
  {
    kind: "contentful-management",
    label: "Contentful management token",
    impact: "anyone can edit, publish or delete your Contentful content",
    rotate: "Revoke the token in Contentful (Settings > CMA tokens)",
    pattern: /\bCFPAT-[A-Za-z0-9_-]{40,}/g
  },
  {
    kind: "contentful-preview",
    label: "Contentful preview token",
    impact: "anyone can read your unpublished drafts",
    rotate: "Regenerate the Content Preview API token in Contentful (Settings > API keys)",
    pattern:
      /(?:preview_?access_?token|previewAccessToken|CONTENTFUL_PREVIEW(?:_ACCESS)?_TOKEN|previewToken)["']?\s*[:=]\s*["']([A-Za-z0-9_-]{40,50})["']/gi,
    group: 1,
    alsoWhen: {
      pattern: /accessToken["']?\s*[:=]\s*["']([A-Za-z0-9_-]{40,50})["']/g,
      context: /preview\.contentful\.com/
    }
  },
  {
    kind: "storyblok-preview",
    label: "Storyblok preview token",
    impact: "anyone can read your unpublished drafts",
    rotate: "Delete the preview token in Storyblok (Settings > Access tokens) and keep only a public token in the site",
    pattern: /(?:accessToken|access_token|token)["']?\s*[:=]\s*["']([A-Za-z0-9]{20,30})["']/g,
    group: 1,
    context: /storyblok/i,
    contextAlso: /version["']?\s*[:=]\s*["']draft["']/
  },
  {
    kind: "sanity-token",
    label: "Sanity API token",
    impact: "anyone can read your drafts and private datasets, and may be able to write content",
    rotate: "Delete the token in Sanity Manage (API > Tokens) and fetch drafts only from the server",
    pattern: /\bsk[A-Za-z0-9]{150,}\b/g,
    context: /sanity/i
  },
  {
    kind: "aws-access-key",
    label: "AWS access key",
    impact: "anyone can use your AWS account with that key's permissions, including running servers on your bill",
    rotate: "Deactivate and delete the access key in AWS IAM (Users > Security credentials) and make a new one",
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g
  },
  {
    kind: "aws-secret-key",
    label: "AWS secret access key",
    impact: "anyone can use your AWS account with that key's permissions",
    rotate: "Deactivate and delete the access key in AWS IAM (Users > Security credentials) and make a new one",
    pattern: /(?:aws_?secret_?access_?key|secretAccessKey)["']?\s*[:=]\s*["']([A-Za-z0-9/+]{40})["']/gi,
    group: 1
  },
  {
    kind: "azure-storage-key",
    label: "Azure storage account key",
    impact: "anyone can read, change or delete every file in that storage account",
    rotate: "Rotate the access keys on the storage account in the Azure portal (Security + networking > Access keys)",
    pattern: /AccountKey=([A-Za-z0-9+/]{86}==)/g,
    group: 1
  },
  {
    kind: "github-token",
    label: "GitHub token",
    impact: "anyone can read your private code and may be able to push to your repositories",
    rotate: "Revoke the token in GitHub (Settings > Developer settings > Personal access tokens) and make a new one",
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{82})\b/g
  },
  {
    kind: "gitlab-token",
    label: "GitLab access token",
    impact: "anyone can read your private code and may be able to push to your repositories",
    rotate: "Revoke the token in GitLab (Preferences > Access tokens) and make a new one",
    pattern: /\bglpat-[A-Za-z0-9_-]{20,}/g
  },
  {
    kind: "slack-token",
    label: "Slack token or webhook",
    impact: "anyone can post messages as your app and may be able to read your Slack workspace",
    rotate: "Regenerate the token or webhook in your Slack app settings (OAuth & Permissions, or Incoming Webhooks)",
    pattern:
      /\bxox[abposr]-[0-9A-Za-z-]{20,}|https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{6,}\/B[A-Z0-9]{6,}\/[A-Za-z0-9]{20,}/g
  },
  {
    kind: "discord-webhook",
    label: "Discord webhook",
    impact: "anyone can post messages into your Discord channel",
    rotate: "Delete the webhook in Discord (Server settings > Integrations > Webhooks) and make a new one",
    pattern: /https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d{15,20}\/[A-Za-z0-9_-]{60,}/g
  },
  {
    kind: "telegram-bot",
    label: "Telegram bot token",
    impact: "anyone can control your Telegram bot and read the messages sent to it",
    rotate: "Revoke the token with @BotFather (/revoke) and update your server",
    pattern: /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g
  },
  {
    kind: "sendgrid",
    label: "SendGrid API key",
    impact: "anyone can send email from your domain, which gets it flagged as spam",
    rotate: "Delete the key in SendGrid (Settings > API Keys) and make a new one",
    pattern: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/g
  },
  {
    kind: "mailgun",
    label: "Mailgun API key",
    impact: "anyone can send email from your domain, which gets it flagged as spam",
    rotate: "Reset the key in Mailgun (API Security) and update your server",
    pattern: /\bkey-[0-9a-f]{32}\b/g,
    context: /mailgun/i
  },
  {
    kind: "mailchimp",
    label: "Mailchimp API key",
    impact: "anyone can read and email your whole subscriber list",
    rotate: "Disable the key in Mailchimp (Profile > Extras > API keys) and make a new one",
    pattern: /\b[0-9a-f]{32}-us\d{1,2}\b/g
  },
  {
    kind: "brevo",
    label: "Brevo API key",
    impact: "anyone can send email from your account and read your contacts",
    rotate: "Delete the key in Brevo (SMTP & API > API keys) and make a new one",
    pattern: /\bxkeysib-[0-9a-f]{64}-[A-Za-z0-9]{16}\b/g
  },
  {
    kind: "resend",
    label: "Resend API key",
    impact: "anyone can send email from your domain",
    rotate: "Delete the key in Resend (API Keys) and make a new one",
    pattern: /\bre_[A-Za-z0-9]{8}_[A-Za-z0-9]{24}\b/g
  },
  {
    kind: "private-key",
    label: "Private key (PEM)",
    impact: "anyone can impersonate your server or service account, or decrypt what the key protects",
    rotate: "Replace the key pair, revoke any certificate or service account key that used it, and redeploy",
    pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/g
  }
];

/** @param {string} [value] */
export function redactSecret(value = "") {
  const text = String(value);
  const keep = Math.min(text.length - 4, Math.max(4, Math.min(12, Math.floor(text.length / 5))));
  return `${text.slice(0, keep)}… (${text.length} ${forCount(text.length, "character", "characters")})`;
}

/** @param {SecretRule} rule @param {string} text */
function matchesFor(rule, text) {
  /** @type {string[]} */
  const found = [];
  /** @param {RegExp} pattern @param {number | undefined} group @param {RegExp | null | undefined} needContext */
  const collect = (pattern, group, needContext) => {
    for (const match of text.matchAll(pattern)) {
      const value = group ? match[group] : match[0];
      if (!value) continue;
      if (needContext && !near(text, match.index, needContext)) continue;
      found.push(value);
    }
  };
  if (rule.contextAlso && !(rule.context?.test(text) && rule.contextAlso.test(text))) return [];
  collect(rule.pattern, rule.group, rule.contextAlso ? null : rule.context);
  if (rule.alsoWhen && rule.alsoWhen.context.test(text)) collect(rule.alsoWhen.pattern, 1, null);
  return [...new Set(found)];
}

/** @param {string} [text] @param {string} [source] */
export function scanForSecrets(text = "", source = "") {
  const body = String(text || "");
  if (!body) return [];
  /** @type {{ kind: string, label: string, prefix: string, source: string }[]} */
  const hits = [];
  for (const rule of SECRET_RULES) {
    for (const value of matchesFor(rule, body).slice(0, 3)) {
      if (/^(x+|0+|your|example|test)/i.test(value.replace(/^[a-z]+[-_](live_|ant-api\d\d-|proj-)?/i, ""))) continue;
      if (/EXAMPLE|x{12,}|0{12,}/i.test(value)) continue;
      hits.push({ kind: rule.kind, label: rule.label, prefix: redactSecret(value), source });
    }
  }
  return hits;
}

/** @param {string} [body] @param {string} [scriptUrl] */
export function sourceMapCandidate(body = "", scriptUrl = "") {
  const tail = String(body || "").slice(-2000);
  const declared = [...tail.matchAll(/\/[/*][#@]\s*sourceMappingURL=([^\s*'"]+)/g)].pop()?.[1] || "";
  if (/^data:/i.test(declared)) return "";
  try {
    return new URL(declared || `${new URL(scriptUrl).pathname.split("/").pop()}.map`, scriptUrl).href;
  } catch {
    return "";
  }
}

/** @param {{ status?: number | null, body?: string } | null | undefined} result */
export function isSourceMap(result) {
  if (!result || result.status !== 200) return false;
  const body = String(result.body || "").trimStart();
  return body.startsWith("{") && /"mappings"\s*:/.test(body.slice(0, 200_000)) && /"sources"\s*:/.test(body);
}

/** @param {string} [host] */
const siteOf = (host = "") => String(host).toLowerCase().split(".").slice(-2).join(".");

/** @param {AuditPage | null | undefined} home @param {string} origin */
export function firstPartyScripts(home, origin) {
  if (!home) return [];
  const site = siteOf(new URL(origin).hostname);
  const urls = /** @type {string[]} filter(Boolean) drops the scripts without a src */ (
    [...(home.rendered?.scripts || []), ...(home.static?.scripts || [])]
      .map((script) => /** @type {{ src?: string }} a bare string has no src, so it reads undefined */ (script)?.src)
      .filter(Boolean)
  );
  return [...new Set(urls)]
    .filter((url) => {
      try {
        const parsed = new URL(url);
        return /^https?:$/.test(parsed.protocol) && siteOf(parsed.hostname) === site;
      } catch {
        return false;
      }
    })
    .slice(0, JS_SCAN_MAX_SCRIPTS);
}

/** @param {string} severity @param {string} title @param {string} why @param {string} evidence @param {string} fix @param {Record<string, unknown>} [extra] */
const finding = (severity, title, why, evidence, fix, extra = {}) => ({
  type: "issue",
  severity,
  title,
  why,
  evidence,
  fix,
  workType: "technical",
  effort: "15-30 min",
  ...extra
});

/** @param {{ secrets?: SecretHit[], sourceMaps?: string[] }} [scan] */
export function jsSecretFindings({ secrets = [], sourceMaps = [] } = {}) {
  const findings = [];
  if (secrets.length) {
    /** @type {Map<string, SecretHit[]>} */
    const byKind = new Map();
    for (const hit of secrets) {
      const list = byKind.get(hit.kind) || [];
      if (!list.some((item) => item.prefix === hit.prefix)) list.push(hit);
      byKind.set(hit.kind, list);
    }
    const rules = SECRET_RULES.filter((rule) => byKind.has(rule.kind));
    findings.push(
      finding(
        "critical",
        "Secret keys are exposed in the site's public JavaScript",
        `Anyone can open your JavaScript and copy these: ${rules.map((rule) => `with the ${rule.label}, ${rule.impact}`).join("; ")}. Bots scan public sites for keys like these within hours.`,
        rules
          .map((rule) =>
            byKind
              .get(rule.kind)
              ?.map((hit) => `${rule.label} ${hit.prefix} in ${hit.source}`)
              .join("; ")
          )
          .join("; ") + ".",
        `Rotate each key now: ${rules.map((rule) => rule.rotate).join("; ")}. Then move the call to your server or an edge function so the key never ships to the browser, and keep only public, read-only keys in front-end code.`,
        {
          effort: "30-60 min",
          acceptance: "No secret, management or preview key appears in any JavaScript file or page the site serves.",
          secretKinds: rules.map((rule) => rule.kind)
        }
      )
    );
  }
  if (sourceMaps.length) {
    findings.push(
      finding(
        "warning",
        "JavaScript source maps are publicly downloadable",
        "A public .js.map file rebuilds your original source code, with comments, file names and internal API routes, which makes it much easier to find keys and weak spots.",
        `These source maps returned your code: ${sourceMaps.slice(0, 5).join(", ")}${sourceMaps.length > 5 ? ` and ${sourceMaps.length - 5} more` : ""}.`,
        "Stop deploying .map files to the public site (in Vite set build.sourcemap to false or 'hidden'; in Next.js keep productionBrowserSourceMaps off), or block *.map at your CDN. Upload them to your error tracker instead.",
        { acceptance: "Requests for the site's .js.map files return 404." }
      )
    );
  }
  return findings;
}
