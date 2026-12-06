import { cleanText } from "./text.js";

export const OPENAI_ADS_DAYS = 30;
const MAX_CAMPAIGNS = 50;
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

const number = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};
const round = (value, places = 2) => Math.round(value * 10 ** places) / 10 ** places;

function metric(row, name, level = "campaign") {
  for (const source of [row, row?.metrics, row?.[level]]) {
    if (!source || typeof source !== "object") continue;
    for (const key of [name, `${level}.${name}`])
      if (source[key] !== undefined && source[key] !== null) return source[key];
  }
  return undefined;
}

export function spendOf(row, level = "campaign") {
  const micros = metric(row, "spend_micros", level);
  if (micros !== undefined) return number(micros) / 1_000_000;
  const spend = metric(row, "spend", level);
  if (spend && typeof spend === "object") {
    if (spend.amount_micros !== undefined) return number(spend.amount_micros) / 1_000_000;
    return number(spend.amount ?? spend.value);
  }
  return number(spend);
}

export function insightRows(payload) {
  const rows = Array.isArray(payload) ? payload : payload?.data || payload?.rows || payload?.insights || [];
  return Array.isArray(rows) ? rows : [];
}

export function parseCampaignInsights(payload) {
  const byId = new Map();
  for (const row of insightRows(payload)) {
    const id = String(row?.campaign_id ?? row?.campaign?.id ?? row?.id ?? "");
    if (!SAFE_ID.test(id)) continue;
    const current = byId.get(id) || {
      id,
      name: "",
      impressions: 0,
      clicks: 0,
      spend: 0,
      conversions: null
    };
    current.name ||= cleanText(row?.campaign_name ?? row?.campaign?.name ?? row?.name ?? "", 120);
    current.impressions += number(metric(row, "impressions"));
    current.clicks += number(metric(row, "clicks"));
    current.spend += spendOf(row);
    const conversions = metric(row, "conversions");
    if (conversions !== undefined) current.conversions = (current.conversions || 0) + number(conversions);
    byId.set(id, current);
  }
  return [...byId.values()];
}

export function parseCampaigns(payload) {
  const byId = new Map();
  for (const row of insightRows(payload)) {
    const id = String(row?.id ?? "");
    if (!SAFE_ID.test(id) || byId.has(id)) continue;
    byId.set(id, { id, name: cleanText(row?.name ?? "", 120), status: String(row?.status ?? "").toLowerCase() });
  }
  return byId;
}

export function auditOpenaiAdsAccount({ account = {}, campaigns = [], statuses = new Map() } = {}) {
  const currency = cleanText(account.currency || "USD", 3).toUpperCase();
  const rows = campaigns.map((row) => {
    const known = statuses.get(row.id) || {};
    return {
      id: row.id,
      name: row.name || known.name || row.id,
      status: known.status || "",
      impressions: Math.round(row.impressions),
      clicks: Math.round(row.clicks),
      spend: round(row.spend),
      conversions: row.conversions === null ? null : round(row.conversions),
      ctr: row.impressions ? round((row.clicks / row.impressions) * 100) : 0
    };
  });
  for (const [id, known] of statuses)
    if (!rows.some((row) => row.id === id))
      rows.push({
        id,
        name: known.name || id,
        status: known.status,
        impressions: 0,
        clicks: 0,
        spend: 0,
        conversions: null,
        ctr: 0
      });
  const sum = (key) => rows.reduce((total, row) => total + (row[key] || 0), 0);
  const tracked = rows.some((row) => row.conversions !== null);
  const totals = {
    impressions: sum("impressions"),
    clicks: sum("clicks"),
    spend: round(sum("spend")),
    conversions: tracked ? round(sum("conversions")) : null
  };
  totals.ctr = totals.impressions ? round((totals.clicks / totals.impressions) * 100) : 0;
  totals.cpc = totals.clicks ? round(totals.spend / totals.clicks) : 0;
  const money = (value) => `${value.toFixed(2)} ${currency}`;
  const problems = [];
  const changes = [];
  const silentFloor = Math.max(5, totals.spend * 0.02);
  const silent = rows.filter((row) => row.spend >= silentFloor && row.clicks === 0);
  if (silent.length) {
    const lost = round(silent.reduce((total, row) => total + row.spend, 0));
    problems.push({
      key: "openaiNoClicks",
      severity: "warning",
      title: "ChatGPT campaigns spending with no clicks",
      evidence: `${silent.length} campaign${silent.length === 1 ? "" : "s"} spent ${money(lost)} in ${OPENAI_ADS_DAYS} days without a single click: ${silent
        .slice(0, 3)
        .map((row) => row.name)
        .join(", ")}.`,
      fix: "Pause them, or rewrite the ad so it answers the question people ask ChatGPT before it names your offer."
    });
    for (const row of silent)
      if (row.status !== "paused")
        changes.push({
          id: `pause_campaign:${row.id}`,
          type: "pause_campaign",
          campaignId: row.id,
          campaigns: [{ id: row.id, name: row.name }],
          spend: row.spend,
          label: `Pause ChatGPT campaign "${row.name}" (${money(row.spend)} spent, no clicks)`
        });
  }
  const weak = totals.ctr
    ? rows.filter((row) => row.impressions >= 1000 && row.clicks > 0 && row.ctr < totals.ctr * 0.4)
    : [];
  if (weak.length)
    problems.push({
      key: "openaiLowCtr",
      severity: "notice",
      title: "ChatGPT ads people scroll past",
      evidence: `${weak
        .map((row) => `${row.name} (${row.ctr}% CTR)`)
        .slice(0, 3)
        .join(", ")} sit far below your account's ${totals.ctr}% click rate.`,
      fix: "Test an ad that names the exact problem from the conversation and a concrete next step on the landing page."
    });
  const idle = rows.filter((row) => row.status === "active" && row.impressions === 0);
  if (idle.length)
    problems.push({
      key: "openaiNoDelivery",
      severity: "notice",
      title: "Active ChatGPT campaigns that showed no ads",
      evidence: `${idle
        .map((row) => row.name)
        .slice(0, 3)
        .join(", ")} ${idle.length === 1 ? "is" : "are"} active but had no impressions in ${OPENAI_ADS_DAYS} days.`,
      fix: "Check the ads passed review, the budget isn't spent, and the targeting isn't too narrow."
    });
  if (totals.spend > 0 && totals.conversions === 0)
    problems.push({
      key: "openaiNoConversions",
      severity: "warning",
      title: "ChatGPT ads with no conversions recorded",
      evidence: `${money(totals.spend)} spent with no conversions recorded.`,
      fix: "Add the OpenAI Ads conversion pixel or conversions API events so you can tell which campaigns pay for themselves."
    });
  return {
    status: "ready",
    platform: "openai",
    account: { id: cleanText(account.id || "", 64), name: cleanText(account.name || "", 120) },
    currency,
    days: OPENAI_ADS_DAYS,
    totals,
    campaigns: rows.sort((a, b) => b.spend - a.spend).slice(0, MAX_CAMPAIGNS),
    problems,
    changes
  };
}

export function openaiAccountTeaser(account) {
  if (account?.status !== "ready") return null;
  return {
    status: "locked",
    problems: account.problems.length,
    spend: account.totals.spend,
    currency: account.currency
  };
}
