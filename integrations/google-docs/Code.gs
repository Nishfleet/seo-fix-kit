var API_ORIGIN = "https://seofixkit.com";
var KEY_PROPERTY = "SEOFIXKIT_API_KEY";
var SITE_PROPERTY = "SEOFIXKIT_SITE";
var COUNTRY_PROPERTY = "SEOFIXKIT_COUNTRY";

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
    country: savedSetting(COUNTRY_PROPERTY)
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
