var API_BASE = "https://seofixkit.com";
var KEY_PROPERTY = "seofixkit.key";
var MAX_SITES = 10;
var MAX_RANK_ROWS = 100000;
var MAX_AUDIT_ROWS = 100000;
var cc = DataStudioApp.createCommunityConnector();

function getAuthType() {
  return cc
    .newAuthTypeResponse()
    .setAuthType(cc.AuthType.KEY)
    .setHelpUrl(API_BASE + "/docs")
    .build();
}

function setCredentials(request) {
  var key = String((request && request.key) || "").trim();
  if (!key || apiFetch_("/v1/projects", null, key).status !== 200) {
    return { errorCode: "INVALID_CREDENTIALS" };
  }
  PropertiesService.getUserProperties().setProperty(KEY_PROPERTY, key);
  return { errorCode: "NONE" };
}

function isAuthValid() {
  var key = PropertiesService.getUserProperties().getProperty(KEY_PROPERTY);
  return Boolean(key) && apiFetch_("/v1/projects", null, key).status === 200;
}

function resetAuth() {
  PropertiesService.getUserProperties().deleteProperty(KEY_PROPERTY);
}

function isAdminUser() {
  return false;
}

function getConfig() {
  var config = cc.getConfig();
  config
    .newInfo()
    .setId("intro")
    .setText(
      "Pick what to chart. Audit history and issues work on every plan; full issue titles, Search Console and keyword rankings need a paid SEO Fix Kit plan."
    );
  config
    .newSelectSingle()
    .setId("dataset")
    .setName("Data")
    .addOption(config.newOptionBuilder().setLabel("Audit score history").setValue("audits"))
    .addOption(config.newOptionBuilder().setLabel("Issues from the latest audit in the date range").setValue("issues"))
    .addOption(config.newOptionBuilder().setLabel("Search Console clicks and impressions by day").setValue("search"))
    .addOption(config.newOptionBuilder().setLabel("AI visibility by check and engine").setValue("ai"))
    .addOption(config.newOptionBuilder().setLabel("AI traffic by day and engine").setValue("aitraffic"))
    .addOption(config.newOptionBuilder().setLabel("Keyword rankings by day").setValue("rankings"))
    .addOption(config.newOptionBuilder().setLabel("Google Maps local results by check").setValue("local"))
    .addOption(config.newOptionBuilder().setLabel("Review topics by check").setValue("reviews"))
    .addOption(
      config.newOptionBuilder().setLabel("Business Profile calls, clicks and views by check").setValue("profile")
    )
    .setAllowOverride(true);
  var sites = config
    .newSelectSingle()
    .setId("site")
    .setName("Site")
    .setHelpText("Leave on All sites to chart every site in the account.")
    .addOption(config.newOptionBuilder().setLabel("All sites").setValue("all"))
    .setAllowOverride(true);
  projectHosts_().forEach(function (host) {
    sites.addOption(config.newOptionBuilder().setLabel(host).setValue(host));
  });
  config
    .newTextInput()
    .setId("tag")
    .setName("Keyword group")
    .setHelpText("Keyword rankings only: leave empty for every keyword, or type one group to chart just its keywords.")
    .setAllowOverride(true);
  config.setDateRangeRequired(true);
  return config.build();
}

function getSchema(request) {
  return { schema: fieldsFor_(dataset_(request)).build() };
}

function getData(request) {
  var dataset = dataset_(request);
  var names = request.fields.map(function (field) {
    return field.name;
  });
  var site = siteParam_(request);
  var range = request.dateRange || {};
  var records;
  if (dataset === "issues") records = issueRecords_(site, range);
  else if (dataset === "search") records = searchRecords_(site, range);
  else if (dataset === "ai") records = aiRecords_(site, range);
  else if (dataset === "aitraffic") records = aiTrafficRecords_(site, range);
  else if (dataset === "rankings") records = rankRecords_(site, range, tagParam_(request));
  else if (dataset === "local") records = localRecords_(site, range);
  else if (dataset === "reviews") records = reviewThemeRecords_(site, range);
  else if (dataset === "profile") records = profileRecords_(site, range);
  else records = auditRows_(site, range).map(auditRecord_);
  return {
    schema: fieldsFor_(dataset).forIds(names).build(),
    rows: records.map(function (record) {
      return {
        values: names.map(function (name) {
          return record[name] === undefined ? null : record[name];
        })
      };
    })
  };
}

function fieldsFor_(dataset) {
  var fields = cc.getFields();
  var types = cc.FieldType;
  var agg = cc.AggregationType;
  dimension_(fields, "date", "Audit date", types.YEAR_MONTH_DAY);
  dimension_(fields, "site", "Site", types.TEXT);
  if (dataset === "search") {
    fields.getFieldById("date").setName("Date");
    metric_(fields, "clicks", "Clicks", types.NUMBER, agg.SUM);
    metric_(fields, "impressions", "Impressions", types.NUMBER, agg.SUM);
    metric_(fields, "ctr", "CTR", types.PERCENT, agg.AVG);
    metric_(fields, "position", "Average position", types.NUMBER, agg.AVG);
    fields.setDefaultDimension("date");
    fields.setDefaultMetric("clicks");
    return fields;
  }
  if (dataset === "ai") {
    fields.getFieldById("date").setName("Check date");
    dimension_(fields, "engine", "Engine", types.TEXT);
    metric_(fields, "mentionRate", "Named", types.PERCENT, agg.AVG);
    metric_(fields, "citationRate", "Cited", types.PERCENT, agg.AVG);
    metric_(fields, "shareOfVoice", "Share of voice", types.PERCENT, agg.AVG);
    metric_(fields, "positiveRate", "Positive tone", types.PERCENT, agg.AVG);
    metric_(fields, "negativeRate", "Negative tone", types.PERCENT, agg.AVG);
    dimension_(fields, "topNegativeAspect", "Top negative topic", types.TEXT);
    metric_(fields, "nonBrandedMentionRate", "Named, non-branded questions", types.PERCENT, agg.AVG);
    metric_(fields, "nonBrandedCitationRate", "Cited, non-branded questions", types.PERCENT, agg.AVG);
    metric_(fields, "nonBrandedShareOfVoice", "Share of voice, non-branded questions", types.PERCENT, agg.AVG);
    metric_(fields, "brandedMentionRate", "Named, branded questions", types.PERCENT, agg.AVG);
    fields.setDefaultDimension("date");
    fields.setDefaultMetric("mentionRate");
    return fields;
  }
  if (dataset === "aitraffic") {
    fields.getFieldById("date").setName("Date");
    dimension_(fields, "engine", "AI engine", types.TEXT);
    metric_(fields, "sessions", "Visits from AI assistants", types.NUMBER, agg.SUM);
    metric_(fields, "crawls", "AI crawler visits", types.NUMBER, agg.SUM);
    metric_(fields, "aiImpressions", "AI Overview impressions and Copilot citations", types.NUMBER, agg.SUM);
    metric_(fields, "aiClicks", "AI Overview and AI Mode clicks", types.NUMBER, agg.SUM);
    dimension_(fields, "aiEstimated", "AI search numbers estimated", types.BOOLEAN);
    fields.setDefaultDimension("date");
    fields.setDefaultMetric("sessions");
    return fields;
  }
  if (dataset === "local") {
    fields.getFieldById("date").setName("Check date");
    dimension_(fields, "keyword", "Maps keyword", types.TEXT);
    metric_(fields, "topThreeShare", "Top 3 share", types.PERCENT, agg.AVG);
    metric_(fields, "averageRank", "Average Maps rank", types.NUMBER, agg.AVG);
    metric_(fields, "points", "Points checked", types.NUMBER, agg.SUM);
    metric_(fields, "topThree", "Points in top 3", types.NUMBER, agg.SUM);
    metric_(fields, "reviews", "Google reviews", types.NUMBER, agg.MAX);
    fields.setDefaultDimension("date");
    fields.setDefaultMetric("topThreeShare");
    return fields;
  }
  if (dataset === "profile") {
    fields.getFieldById("date").setName("Check date");
    metric_(fields, "views", "Profile views, last 28 days", types.NUMBER, agg.MAX);
    metric_(fields, "calls", "Calls, last 28 days", types.NUMBER, agg.MAX);
    metric_(fields, "websiteClicks", "Website clicks, last 28 days", types.NUMBER, agg.MAX);
    metric_(fields, "directions", "Direction requests, last 28 days", types.NUMBER, agg.MAX);
    metric_(fields, "messages", "Messages, last 28 days", types.NUMBER, agg.MAX);
    metric_(fields, "bookings", "Bookings, last 28 days", types.NUMBER, agg.MAX);
    fields.setDefaultDimension("date");
    fields.setDefaultMetric("calls");
    return fields;
  }
  if (dataset === "reviews") {
    fields.getFieldById("date").setName("Check date");
    dimension_(fields, "theme", "Review topic", types.TEXT);
    metric_(fields, "praise", "Praise share", types.PERCENT, agg.AVG);
    metric_(fields, "complaints", "Complaint share", types.PERCENT, agg.AVG);
    metric_(fields, "rivalsPraise", "Rivals' praise share", types.PERCENT, agg.AVG);
    metric_(fields, "rivalsComplaints", "Rivals' complaint share", types.PERCENT, agg.AVG);
    metric_(fields, "mentions", "Reviews mentioning it", types.NUMBER, agg.SUM);
    metric_(fields, "reviews", "Reviews read", types.NUMBER, agg.MAX);
    fields.setDefaultDimension("theme");
    fields.setDefaultMetric("complaints");
    return fields;
  }
  if (dataset === "rankings") {
    fields.getFieldById("date").setName("Check date");
    dimension_(fields, "keyword", "Keyword", types.TEXT);
    dimension_(fields, "market", "Market", types.TEXT);
    dimension_(fields, "location", "Location", types.TEXT);
    dimension_(fields, "device", "Device", types.TEXT);
    dimension_(fields, "engine", "Engine", types.TEXT);
    dimension_(fields, "tags", "Keyword groups", types.TEXT);
    dimension_(fields, "rankingUrl", "Ranking page", types.URL);
    metric_(fields, "position", "Position", types.NUMBER, agg.AVG);
    metric_(fields, "bestPosition", "Best position", types.NUMBER, agg.MIN);
    metric_(fields, "rankedKeywords", "Ranked keywords", types.NUMBER, agg.SUM);
    metric_(fields, "topThree", "In top 3", types.NUMBER, agg.SUM);
    metric_(fields, "topTen", "In top 10", types.NUMBER, agg.SUM);
    metric_(fields, "checks", "Checks", types.NUMBER, agg.SUM);
    fields.setDefaultDimension("date");
    fields.setDefaultMetric("position");
    return fields;
  }
  dimension_(fields, "reportId", "Report ID", types.TEXT);
  if (dataset === "issues") {
    dimension_(fields, "issueTitle", "Issue", types.TEXT);
    dimension_(fields, "issueArea", "Issue area", types.TEXT);
    dimension_(fields, "severity", "Severity", types.TEXT);
    dimension_(fields, "pageUrl", "Page", types.URL);
    metric_(fields, "issueCount", "Issues", types.NUMBER, agg.SUM);
    fields.setDefaultDimension("issueArea");
    fields.setDefaultMetric("issueCount");
    return fields;
  }
  dimension_(fields, "auditedAt", "Audited at", types.YEAR_MONTH_DAY_SECOND);
  dimension_(fields, "pageUrl", "Audited URL", types.URL);
  metric_(fields, "score", "Score", types.NUMBER, agg.AVG);
  metric_(fields, "critical", "Critical", types.NUMBER, agg.AVG);
  metric_(fields, "warnings", "Warnings", types.NUMBER, agg.AVG);
  metric_(fields, "notices", "Notices", types.NUMBER, agg.AVG);
  metric_(fields, "totalIssues", "Total issues", types.NUMBER, agg.AVG);
  metric_(fields, "pagesCrawled", "Pages crawled", types.NUMBER, agg.AVG);
  metric_(fields, "audits", "Audits", types.NUMBER, agg.SUM);
  fields.setDefaultDimension("date");
  fields.setDefaultMetric("score");
  return fields;
}

function dimension_(fields, id, name, type) {
  fields.newDimension().setId(id).setName(name).setType(type);
}

function metric_(fields, id, name, type, aggregation) {
  fields.newMetric().setId(id).setName(name).setType(type).setAggregation(aggregation);
}

function auditRows_(site, range) {
  var query = "?from=" + encodeURIComponent(range.startDate || "") + "&to=" + encodeURIComponent(range.endDate || "");
  if (site) query += "&site=" + encodeURIComponent(site);
  var rows = [];
  var cursor = "";
  do {
    var body = apiJson_("/v1/looker/audits" + query + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""));
    rows = rows.concat(body.rows || []);
    cursor = body.next_cursor || "";
  } while (cursor && rows.length < MAX_AUDIT_ROWS);
  if (cursor) {
    throwUserError_(
      "This date range has more than 100,000 audits. Pick one site or a shorter range so no audits are left out."
    );
  }
  return rows;
}

function auditRecord_(row) {
  return {
    date: compactDate_(row.date),
    auditedAt: compactDate_(row.audited_at).slice(0, 14),
    site: row.site,
    reportId: row.report_id,
    pageUrl: row.url,
    score: row.score,
    critical: row.critical,
    warnings: row.warnings,
    notices: row.notices,
    totalIssues: row.total_issues,
    pagesCrawled: row.pages_crawled,
    audits: 1
  };
}

function aiRecords_(site, range) {
  var query = "?from=" + encodeURIComponent(range.startDate || "") + "&to=" + encodeURIComponent(range.endDate || "");
  if (site) query += "&site=" + encodeURIComponent(site);
  var fraction = function (value) {
    return value === null || value === undefined ? null : value / 100;
  };
  return (apiJson_("/v1/looker/ai-visibility" + query).rows || []).map(function (row) {
    return {
      date: compactDate_(row.date),
      site: row.site,
      engine: row.engine,
      mentionRate: fraction(row.mention_rate),
      citationRate: fraction(row.citation_rate),
      shareOfVoice: fraction(row.share_of_voice),
      positiveRate: fraction(row.positive_rate),
      negativeRate: fraction(row.negative_rate),
      topNegativeAspect: row.top_negative_aspect || null,
      nonBrandedMentionRate: fraction(row.non_branded_mention_rate),
      nonBrandedCitationRate: fraction(row.non_branded_citation_rate),
      nonBrandedShareOfVoice: fraction(row.non_branded_share_of_voice),
      brandedMentionRate: fraction(row.branded_mention_rate)
    };
  });
}

function aiTrafficRecords_(site, range) {
  var query = "?from=" + encodeURIComponent(range.startDate || "") + "&to=" + encodeURIComponent(range.endDate || "");
  if (site) query += "&site=" + encodeURIComponent(site);
  var body = apiJson_("/v1/looker/ai-traffic" + query);
  if (body.truncated) {
    throwUserError_(
      "This date range has more than 5,000 AI traffic rows. Pick one site or a shorter range so no days are left out."
    );
  }
  return (body.rows || []).map(function (row) {
    return {
      date: compactDate_(row.day),
      site: row.host,
      engine: row.engine,
      sessions: row.sessions,
      crawls: row.crawls,
      aiImpressions: row.ai_impressions,
      aiClicks: row.ai_clicks,
      aiEstimated: Boolean(row.ai_estimated)
    };
  });
}

function rankRecords_(site, range, tag) {
  var query = "?from=" + encodeURIComponent(range.startDate || "") + "&to=" + encodeURIComponent(range.endDate || "");
  if (site) query += "&site=" + encodeURIComponent(site);
  var rows = [];
  var cursor = "";
  do {
    var body = apiJson_("/v1/looker/rankings" + query + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""));
    rows = rows.concat(body.rows || []);
    cursor = body.next_cursor || "";
  } while (cursor && rows.length < MAX_RANK_ROWS);
  if (cursor) {
    throwUserError_(
      "This date range has more than 100,000 keyword checks. Pick one site or a shorter range so no days are left out."
    );
  }
  if (tag) {
    rows = rows.filter(function (row) {
      return (
        String(row.tags || "")
          .toLowerCase()
          .split(", ")
          .indexOf(tag) >= 0
      );
    });
  }
  return rows.map(function (row) {
    var position = row.position === null || row.position === undefined ? null : row.position;
    return {
      date: compactDate_(row.date),
      site: row.site,
      keyword: row.keyword,
      market: row.market,
      location: row.location || "Whole country",
      device: row.device,
      engine: row.engine,
      tags: row.tags || "",
      rankingUrl: row.url,
      position: position,
      bestPosition: position,
      rankedKeywords: row.ranked ? 1 : 0,
      topThree: position !== null && position <= 3 ? 1 : 0,
      topTen: position !== null && position <= 10 ? 1 : 0,
      checks: 1
    };
  });
}

function localRecords_(site, range) {
  var query = "?from=" + encodeURIComponent(range.startDate || "") + "&to=" + encodeURIComponent(range.endDate || "");
  if (site) query += "&site=" + encodeURIComponent(site);
  var body = apiJson_("/v1/looker/local" + query);
  if (body.truncated) {
    throwUserError_(
      "This date range has more than 400 local checks. Pick one site or a shorter range so no days are left out."
    );
  }
  return (body.rows || []).map(function (row) {
    return {
      date: compactDate_(row.date),
      site: row.site,
      keyword: row.keyword,
      topThreeShare: row.top_three_share,
      averageRank: row.average_rank,
      points: row.points,
      topThree: row.top_three,
      reviews: row.reviews
    };
  });
}

function profileRecords_(site, range) {
  var query = "?from=" + encodeURIComponent(range.startDate || "") + "&to=" + encodeURIComponent(range.endDate || "");
  if (site) query += "&site=" + encodeURIComponent(site);
  var body = apiJson_("/v1/looker/business-profile" + query);
  if (body.truncated) {
    throwUserError_(
      "This date range has more than 400 local checks. Pick one site or a shorter range so no days are left out."
    );
  }
  return (body.rows || []).map(function (row) {
    return {
      date: compactDate_(row.date),
      site: row.site,
      views: row.views,
      calls: row.calls,
      websiteClicks: row.website_clicks,
      directions: row.directions,
      messages: row.messages,
      bookings: row.bookings
    };
  });
}

function reviewThemeRecords_(site, range) {
  var query = "?from=" + encodeURIComponent(range.startDate || "") + "&to=" + encodeURIComponent(range.endDate || "");
  if (site) query += "&site=" + encodeURIComponent(site);
  var body = apiJson_("/v1/looker/review-themes" + query);
  if (body.truncated) {
    throwUserError_(
      "This date range has more than 400 review topic checks. Pick one site or a shorter range so no days are left out."
    );
  }
  return (body.rows || []).map(function (row) {
    return {
      date: compactDate_(row.date),
      site: row.site,
      theme: row.theme,
      praise: row.praise,
      complaints: row.complaints,
      rivalsPraise: row.rivals_praise,
      rivalsComplaints: row.rivals_complaints,
      mentions: row.mentions,
      reviews: row.reviews
    };
  });
}

function issueRecords_(site, range) {
  var latest = {};
  auditRows_(site, range).forEach(function (row) {
    if (row.report_available) latest[row.site] = row;
  });
  var records = [];
  Object.keys(latest).forEach(function (host) {
    var audit = latest[host];
    var body = apiJson_("/v1/audits/" + encodeURIComponent(audit.report_id) + "/issues");
    (body.issues || []).forEach(function (issue) {
      records.push({
        date: compactDate_(audit.date),
        site: host,
        reportId: audit.report_id,
        issueTitle: issue.title || (body.teaser ? "Locked: upgrade to see this issue" : ""),
        issueArea: issue.area || "Other",
        severity: issue.severity || "",
        pageUrl: issue.page_url || "",
        issueCount: 1
      });
    });
  });
  return records;
}

function searchRecords_(site, range) {
  var hosts = site ? [site] : projectHosts_().slice(0, MAX_SITES);
  var records = [];
  hosts.forEach(function (host) {
    var response = apiFetch_("/v1/search-console/query", {
      site: host,
      startDate: range.startDate,
      endDate: range.endDate,
      dimensions: ["date"],
      limit: 5000
    });
    var body = parseBody_(response);
    if (response.status === 404 && body.code === "SITE_NOT_FOUND" && !site) return;
    if (response.status !== 200) throwUserError_(body.error || "SEO Fix Kit returned " + response.status + ".");
    (body.rows || []).forEach(function (row) {
      records.push({
        date: compactDate_(row.keys.date),
        site: host,
        clicks: row.clicks,
        impressions: row.impressions,
        ctr: row.ctr,
        position: row.position
      });
    });
  });
  return records;
}

function projectHosts_() {
  return (apiJson_("/v1/projects").projects || []).map(function (project) {
    return project.host;
  });
}

function dataset_(request) {
  var value = request && request.configParams && request.configParams.dataset;
  return ["issues", "search", "ai", "rankings", "local", "reviews", "profile"].indexOf(value) >= 0 ? value : "audits";
}

function siteParam_(request) {
  var value = request && request.configParams && request.configParams.site;
  return value && value !== "all" ? value : "";
}

function tagParam_(request) {
  var value = request && request.configParams && request.configParams.tag;
  return String(value || "")
    .trim()
    .toLowerCase();
}

function compactDate_(value) {
  return String(value || "").replace(/[^0-9]/g, "");
}

function apiFetch_(path, payload, key) {
  var token = key || PropertiesService.getUserProperties().getProperty(KEY_PROPERTY) || "";
  var options = {
    method: payload ? "post" : "get",
    headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    muteHttpExceptions: true
  };
  if (payload) {
    options.contentType = "application/json";
    options.payload = JSON.stringify(payload);
  }
  var response = UrlFetchApp.fetch(API_BASE + path, options);
  return { status: response.getResponseCode(), text: response.getContentText() };
}

function parseBody_(response) {
  try {
    return JSON.parse(response.text);
  } catch (error) {
    return {};
  }
}

function apiJson_(path) {
  var response = apiFetch_(path);
  var body = parseBody_(response);
  if (response.status !== 200) throwUserError_(body.error || "SEO Fix Kit returned " + response.status + ".");
  return body;
}

function throwUserError_(message) {
  cc.newUserError().setDebugText(message).setText(message).throwException();
}
