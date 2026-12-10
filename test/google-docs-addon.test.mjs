import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

function properties() {
  const values = new Map();
  return {
    getProperty: (name) => values.get(name) ?? null,
    setProperty: (name, value) => values.set(name, value),
    deleteProperty: (name) => values.delete(name)
  };
}

const briefReply = () => ({ code: 200, body: { brief: { id: "b1" } } });

function addOn(reply = briefReply) {
  const user = properties();
  const sent = [];
  const documents = [properties()];
  const context = {
    PropertiesService: { getUserProperties: () => user, getDocumentProperties: () => documents.at(-1) },
    DocumentApp: {
      getActiveDocument: () => ({ getName: () => "Draft", getBody: () => ({ getNumChildren: () => 0 }) }),
      ParagraphHeading: {}
    },
    UrlFetchApp: {
      fetch: (url, init) => {
        sent.push({ url, method: init.method, body: init.payload ? JSON.parse(init.payload) : null });
        const { code, body } = reply(url, init);
        return { getResponseCode: () => code, getContentText: () => JSON.stringify(body) };
      }
    }
  };
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL("../integrations/google-docs/Code.gs", import.meta.url), "utf8"), context);
  user.setProperty("SEOFIXKIT_API_KEY", `sfk_live_${"a".repeat(48)}`);
  context.draftHtml = () => "<p>draft</p>";
  return { context, sent, newDocument: () => documents.push(properties()) };
}

test("the Docs add-on sends the site and country with a brief and remembers them", () => {
  const { context, sent, newDocument } = addOn();
  context.startBrief({ keyword: "crm", title: "CRM", site: "shop.co.uk", country: "GB" });
  assert.equal(sent[0].url, "https://seofixkit.com/v1/content-briefs");
  assert.deepEqual([sent[0].body.site, sent[0].body.country], ["shop.co.uk", "GB"]);
  assert.deepEqual([context.sidebarState().site, context.sidebarState().country], ["shop.co.uk", "GB"]);

  newDocument();
  assert.equal(context.sidebarState().site, "shop.co.uk", "a new document offers the last site");
  context.startBrief({ keyword: "crm", title: "CRM", site: "shop.co.uk", country: "" });
  assert.equal(sent[1].body.country, undefined, "no country lets the site's own search country decide");
  context.startBrief({ keyword: "crm", title: "CRM", site: "", country: "gb; drop" });
  assert.deepEqual([sent[2].body.site, sent[2].body.country], [undefined, undefined]);
  assert.equal(context.sidebarState().site, "", "clearing the site sticks for this document");
});

test("the Docs add-on saves a writer link draft only over the version it opened", () => {
  const token = "c".repeat(40);
  const replies = [
    { code: 200, body: { mode: "edit", brief: { keyword: "crm", plan: null }, draft: { updatedAt: "T1" } } },
    { code: 200, body: { ok: true, updatedAt: "T2", details: { score: 40 } } },
    { code: 409, body: { error: "This draft changed since you opened it.", draft: { updatedAt: "T3" } } }
  ];
  const { context, sent } = addOn(() => replies.shift());
  context.openSavedBrief(token);
  assert.equal(context.scoreSavedBrief({ title: "CRM", mode: "edit" }).score, 40);
  assert.equal(sent[1].url, `https://seofixkit.com/api/brief-shares/${token}/draft`);
  assert.deepEqual([sent[1].body.baseUpdatedAt, sent[1].body.client], ["T1", "docs"]);
  assert.throws(() => context.scoreSavedBrief({ title: "CRM", mode: "edit" }), /changed this draft/);
  assert.equal(sent[2].body.baseUpdatedAt, "T2", "the next save checks against what this document saved");
});
