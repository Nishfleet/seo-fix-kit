const SERVICE = "https://seofixkit.com";

function onOpen() {
  DocumentApp.getUi().createAddonMenu().addItem("Open content score", "showSidebar").addToUi();
}

function onInstall() {
  onOpen();
}

function showSidebar() {
  const html = HtmlService.createHtmlOutputFromFile("Sidebar").setTitle("SEO Fix Kit content score");
  DocumentApp.getUi().showSidebar(html);
}

function hasKey() {
  return Boolean(PropertiesService.getUserProperties().getProperty("SEOFIXKIT_API_KEY"));
}

function saveKey(key) {
  const clean = String(key || "").trim();
  if (!/^sfk_[A-Za-z0-9_]+$/.test(clean)) throw new Error("That doesn't look like an SEO Fix Kit API key.");
  PropertiesService.getUserProperties().setProperty("SEOFIXKIT_API_KEY", clean);
  return true;
}

function call(path, body) {
  const key = PropertiesService.getUserProperties().getProperty("SEOFIXKIT_API_KEY");
  if (!key) throw new Error("Add your API key first.");
  const response = UrlFetchApp.fetch(SERVICE + path, {
    method: "post",
    contentType: "application/json",
    headers: { authorization: "Bearer " + key },
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });
  const data = JSON.parse(response.getContentText() || "{}");
  if (response.getResponseCode() >= 400) throw new Error(data.error || "SEO Fix Kit couldn't answer right now.");
  return data;
}

function escapeHtml(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function documentHtml() {
  const doc = DocumentApp.getActiveDocument();
  const tags = {};
  tags[DocumentApp.ParagraphHeading.TITLE] = "h1";
  tags[DocumentApp.ParagraphHeading.HEADING1] = "h1";
  tags[DocumentApp.ParagraphHeading.HEADING2] = "h2";
  tags[DocumentApp.ParagraphHeading.HEADING3] = "h3";
  const parts = [];
  const body = doc.getBody();
  for (let index = 0; index < body.getNumChildren(); index += 1) {
    const child = body.getChild(index);
    const type = child.getType();
    if (type === DocumentApp.ElementType.PARAGRAPH) {
      const paragraph = child.asParagraph();
      const text = paragraph.getText().trim();
      if (!text) continue;
      const tag = tags[paragraph.getHeading()] || "p";
      parts.push("<" + tag + ">" + escapeHtml(text) + "</" + tag + ">");
    } else if (type === DocumentApp.ElementType.LIST_ITEM) {
      parts.push("<ul><li>" + escapeHtml(child.asListItem().getText()) + "</li></ul>");
    } else if (type === DocumentApp.ElementType.TABLE) {
      parts.push("<table><tr><td>" + escapeHtml(child.asTable().getText()) + "</td></tr></table>");
    } else if (type === DocumentApp.ElementType.INLINE_IMAGE) {
      parts.push("<img>");
    }
  }
  return { title: doc.getName(), html: parts.join("\n") };
}

function startBrief(keyword, country) {
  const draft = documentHtml();
  return call("/v1/content-briefs", {
    keyword: keyword,
    country: country || undefined,
    title: draft.title,
    html: draft.html
  });
}

function scoreDocument(briefId) {
  const draft = documentHtml();
  return call("/v1/content-briefs/" + encodeURIComponent(briefId) + "/score", draft).score;
}
