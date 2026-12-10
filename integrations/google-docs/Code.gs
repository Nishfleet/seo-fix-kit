var API_ORIGIN = "https://seofixkit.com";
var KEY_PROPERTY = "SEOFIXKIT_API_KEY";
var SITE_PROPERTY = "SEOFIXKIT_SITE";
var COUNTRY_PROPERTY = "SEOFIXKIT_COUNTRY";
var BRIEF_PROPERTY = "SEOFIXKIT_BRIEF";
var BASE_PROPERTY = "SEOFIXKIT_DRAFT_BASE";

function onOpen() {
  DocumentApp.getUi().createAddonMenu().addItem("Check this draft", "showSidebar").addToUi();
}

function onInstall(e) {
  onOpen(e);
}

function showSidebar() {
  DocumentApp.getUi().showSidebar(HtmlService.createHtmlOutputFromFile("Sidebar").setTitle("SEO Fix Kit"));
}

function sidebarState() {
  return {
    connected: Boolean(PropertiesService.getUserProperties().getProperty(KEY_PROPERTY)),
    title: DocumentApp.getActiveDocument().getName(),
    site: savedSetting(SITE_PROPERTY),
    country: savedSetting(COUNTRY_PROPERTY),
    savedBrief: PropertiesService.getDocumentProperties().getProperty(BRIEF_PROPERTY) || ""
  };
}

function savedSetting(name) {
  var own = PropertiesService.getDocumentProperties().getProperty(name);
  if (own !== null) return own;
  return PropertiesService.getUserProperties().getProperty(name) || "";
}

function rememberSetting(name, value) {
  var clean = String(value || "").trim();
  PropertiesService.getDocumentProperties().setProperty(name, clean);
  if (clean) PropertiesService.getUserProperties().setProperty(name, clean);
  return clean;
}

function saveApiKey(key) {
  var clean = String(key || "").trim();
  if (!/^sfk_live_[a-f0-9]{48}$/.test(clean))
    throw new Error("That doesn't look like an SEO Fix Kit API key (sfk_live_…).");
  PropertiesService.getUserProperties().setProperty(KEY_PROPERTY, clean);
  return sidebarState();
}

function forgetApiKey() {
  PropertiesService.getUserProperties().deleteProperty(KEY_PROPERTY);
  return sidebarState();
}

function escapeHtml(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

var HEADING_TAGS = {};
HEADING_TAGS[DocumentApp.ParagraphHeading.TITLE] = "h1";
HEADING_TAGS[DocumentApp.ParagraphHeading.HEADING1] = "h1";
HEADING_TAGS[DocumentApp.ParagraphHeading.HEADING2] = "h2";
HEADING_TAGS[DocumentApp.ParagraphHeading.HEADING3] = "h3";
HEADING_TAGS[DocumentApp.ParagraphHeading.HEADING4] = "h4";

function draftHtml() {
  var body = DocumentApp.getActiveDocument().getBody();
  var out = [];
  var inList = false;
  for (var index = 0; index < body.getNumChildren(); index += 1) {
    var child = body.getChild(index);
    var type = child.getType();
    if (type === DocumentApp.ElementType.LIST_ITEM) {
      if (!inList) out.push("<ul>");
      inList = true;
      out.push("<li>" + escapeHtml(child.asListItem().getText()) + "</li>");
      continue;
    }
    if (inList) out.push("</ul>");
    inList = false;
    if (type === DocumentApp.ElementType.PARAGRAPH) {
      var paragraph = child.asParagraph();
      var text = paragraph.getText();
      if (text.trim()) {
        var tag = HEADING_TAGS[paragraph.getHeading()] || "p";
        out.push("<" + tag + ">" + escapeHtml(text) + "</" + tag + ">");
      }
      out.push(imageTags(paragraph));
    } else if (type === DocumentApp.ElementType.TABLE) {
      out.push("<table><tr><td>" + escapeHtml(child.asTable().getText()) + "</td></tr></table>");
    }
  }
  if (inList) out.push("</ul>");
  return "<main>" + out.join("") + "</main>";
}

function imageTags(paragraph) {
  var tags = [];
  for (var index = 0; index < paragraph.getNumChildren(); index += 1) {
    var part = paragraph.getChild(index);
    if (part.getType() !== DocumentApp.ElementType.INLINE_IMAGE) continue;
    var image = part.asInlineImage();
    var alt = image.getAltDescription() || image.getAltTitle();
    tags.push(alt ? '<img alt="' + escapeHtml(alt) + '">' : "<img>");
  }
  return tags.join("");
}

function checkDraft(form) {
  var key = PropertiesService.getUserProperties().getProperty(KEY_PROPERTY);
  if (!key) throw new Error("Add your SEO Fix Kit API key first.");
  var competitors = String(form.competitors || "")
    .split(/\s+/)
    .filter(function (url) {
      return /^https:\/\//.test(url);
    })
    .slice(0, 5);
  var response = UrlFetchApp.fetch(API_ORIGIN + "/v1/draft-check", {
    method: "post",
    contentType: "application/json",
    headers: { authorization: "Bearer " + key },
    muteHttpExceptions: true,
    payload: JSON.stringify({
      html: draftHtml(),
      title: String(form.title || "").slice(0, 300),
      keyword: String(form.keyword || "").slice(0, 120),
      competitor_urls: competitors
    })
  });
  var data = {};
  try {
    data = JSON.parse(response.getContentText());
  } catch (error) {
    data = {};
  }
  if (response.getResponseCode() === 409 && data.draft)
    throw new Error(
      "Someone changed this draft on SEO Fix Kit since you opened the brief here. Open the writer link to compare, or paste the link here again to save over it (their version stays in Earlier versions)."
    );
  if (response.getResponseCode() >= 400) throw new Error(data.error || "SEO Fix Kit didn't answer. Try again.");
  return data;
}

function callApi(path, body) {
  var key = PropertiesService.getUserProperties().getProperty(KEY_PROPERTY);
  if (!key) throw new Error("Add your SEO Fix Kit API key first.");
  var response = UrlFetchApp.fetch(API_ORIGIN + path, {
    method: "post",
    contentType: "application/json",
    headers: { authorization: "Bearer " + key },
    muteHttpExceptions: true,
    payload: JSON.stringify(body)
  });
  var data = {};
  try {
    data = JSON.parse(response.getContentText());
  } catch (error) {
    data = {};
  }
  if (response.getResponseCode() === 409 && data.draft)
    throw new Error(
      "Someone changed this draft on SEO Fix Kit since you opened the brief here. Open the writer link to compare, or paste the link here again to save over it (their version stays in Earlier versions)."
    );
  if (response.getResponseCode() >= 400) throw new Error(data.error || "SEO Fix Kit didn't answer. Try again.");
  return data;
}

function startBrief(form) {
  var site = rememberSetting(SITE_PROPERTY, String(form.site || "").slice(0, 200));
  var country = rememberSetting(COUNTRY_PROPERTY, /^[A-Z]{2}$/.test(form.country || "") ? form.country : "");
  var body = {
    keyword: String(form.keyword || "").slice(0, 120),
    title: String(form.title || "").slice(0, 300),
    html: draftHtml()
  };
  if (site) body.site = site;
  if (country) body.country = country;
  return callApi("/v1/content-briefs", body);
}

function scoreDocument(form) {
  var path = "/v1/content-briefs/" + encodeURIComponent(String(form.briefId || "")) + "/score";
  return callApi(path, { title: String(form.title || "").slice(0, 300), html: draftHtml() }).score;
}

function briefRef(value) {
  var text = String(value || "").trim();
  var share = text.match(/\/beta\/brief\/([a-f0-9]{40})/) || text.match(/^([a-f0-9]{40})$/);
  if (share) return { token: share[1], ref: share[1] };
  var id = text.match(/^([a-f0-9]{20})$/);
  if (id) return { id: id[1], ref: id[1] };
  return null;
}

function requestJson(method, path, body, withKey) {
  var headers = {};
  if (withKey) {
    var key = PropertiesService.getUserProperties().getProperty(KEY_PROPERTY);
    if (!key) throw new Error("Add your SEO Fix Kit API key first, or paste a writer link instead of a brief ID.");
    headers.authorization = "Bearer " + key;
  }
  var options = { method: method, headers: headers, muteHttpExceptions: true };
  if (body) {
    options.contentType = "application/json";
    options.payload = JSON.stringify(body);
  }
  var response = UrlFetchApp.fetch(API_ORIGIN + path, options);
  var data = {};
  try {
    data = JSON.parse(response.getContentText());
  } catch (error) {
    data = {};
  }
  if (response.getResponseCode() === 409 && data.draft)
    throw new Error(
      "Someone changed this draft on SEO Fix Kit since you opened the brief here. Open the writer link to compare, or paste the link here again to save over it (their version stays in Earlier versions)."
    );
  if (response.getResponseCode() >= 400) throw new Error(data.error || "SEO Fix Kit didn't answer. Try again.");
  return data;
}

function briefExtras(plan) {
  var added = [];
  var outline = (plan && plan.outline) || [];
  for (var index = 0; index < outline.length; index += 1) {
    var item = outline[index];
    if (!item.yours) continue;
    if (item.h2 === "Questions to answer") added = added.concat(item.h3 || []);
    else added.push(item.h2);
  }
  return added;
}

function openSavedBrief(value) {
  var ref = briefRef(value);
  if (!ref) throw new Error("Paste a writer link or a brief ID from SEO Fix Kit.");
  var summary;
  if (ref.token) {
    var shared = requestJson("get", "/api/brief-shares/" + ref.token, null, false);
    rememberDraftBase(shared.draft ? shared.draft.updatedAt : null);
    summary = {
      keyword: shared.brief.keyword,
      mode: shared.mode,
      notes: shared.brief.notes || "",
      targetWords: shared.brief.targetWords || (shared.brief.plan && shared.brief.plan.targetWords) || null,
      added: briefExtras(shared.brief.plan)
    };
  } else {
    var own = requestJson("get", "/v1/content-briefs/" + ref.id, null, true).brief;
    summary = {
      keyword: own.keyword,
      mode: "owner",
      notes: own.notes || "",
      targetWords: (own.plan && own.plan.targetWords) || own.wordCount || null,
      added: briefExtras(own.plan)
    };
  }
  PropertiesService.getDocumentProperties().setProperty(BRIEF_PROPERTY, ref.ref);
  summary.ref = ref.ref;
  return summary;
}

function rememberDraftBase(updatedAt) {
  PropertiesService.getDocumentProperties().setProperty(BASE_PROPERTY, JSON.stringify({ at: updatedAt || null }));
}

function draftBase() {
  var stored = PropertiesService.getDocumentProperties().getProperty(BASE_PROPERTY);
  if (!stored) return undefined;
  try {
    return JSON.parse(stored).at;
  } catch (error) {
    return undefined;
  }
}

function forgetSavedBrief() {
  PropertiesService.getDocumentProperties().deleteProperty(BRIEF_PROPERTY);
  PropertiesService.getDocumentProperties().deleteProperty(BASE_PROPERTY);
  return sidebarState();
}

function draftMarkdown() {
  var body = DocumentApp.getActiveDocument().getBody();
  var marks = {};
  marks[DocumentApp.ParagraphHeading.TITLE] = "# ";
  marks[DocumentApp.ParagraphHeading.HEADING1] = "# ";
  marks[DocumentApp.ParagraphHeading.HEADING2] = "## ";
  marks[DocumentApp.ParagraphHeading.HEADING3] = "### ";
  marks[DocumentApp.ParagraphHeading.HEADING4] = "### ";
  var lines = [];
  for (var index = 0; index < body.getNumChildren(); index += 1) {
    var child = body.getChild(index);
    var type = child.getType();
    if (type === DocumentApp.ElementType.LIST_ITEM) lines.push("- " + child.asListItem().getText());
    else if (type === DocumentApp.ElementType.PARAGRAPH) {
      var paragraph = child.asParagraph();
      if (paragraph.getText().trim()) lines.push((marks[paragraph.getHeading()] || "") + paragraph.getText());
    } else if (type === DocumentApp.ElementType.TABLE) lines.push(child.asTable().getText());
  }
  return lines.join("\n\n");
}

function scoreSavedBrief(form) {
  var ref = briefRef(PropertiesService.getDocumentProperties().getProperty(BRIEF_PROPERTY));
  if (!ref) throw new Error("Open a saved brief first.");
  var title = String(form.title || "").slice(0, 300);
  if (ref.id) return callApi("/v1/content-briefs/" + ref.id + "/score", { title: title, html: draftHtml() }).score;
  if (form.mode === "edit") {
    var payload = { title: title, html: draftHtml(), body: draftMarkdown(), client: "docs" };
    var base = draftBase();
    if (base !== undefined) payload.baseUpdatedAt = base;
    var saved = requestJson("put", "/api/brief-shares/" + ref.token + "/draft", payload, false);
    rememberDraftBase(saved.updatedAt);
    return saved.details;
  }
  return requestJson("post", "/api/brief-shares/" + ref.token + "/score", { title: title, html: draftHtml() }, false)
    .score;
}
