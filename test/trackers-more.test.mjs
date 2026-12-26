import assert from "node:assert/strict";
import test from "node:test";
import {
  MONDAY_API_VERSION,
  NOTION_API_VERSION,
  cleanTrackerConfig,
  notionBlocks,
  trackerFollowUp,
  trackerLabel,
  trackerRequest,
  trackerResult
} from "../shared/trackers.js";

const ITEM = {
  issueId: "missing-title-home",
  title: "Missing title tag",
  severity: "warning",
  pageUrl: "https://shop.example.com/",
  pageLabel: "home",
  proof: "No <title> in the HTML.",
  fix: "Add a unique title.",
  snippet: "<title>Shop</title>",
  acceptance: "The page has one title."
};
const REPORT = "https://seofixkit.com/beta/reports/r1";
const TRELLO = { key: "a".repeat(32), token: `ATTA${"b".repeat(60)}`, listId: "c".repeat(24) };

async function send(provider, config, status, payload) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return { status, json: async () => payload };
  };
  const { url, init } = trackerRequest(provider, config, ITEM, REPORT);
  const response = await fetcher(url, init);
  return { calls, result: trackerResult(provider, response.status, await response.json(), config) };
}

test("new trackers check their settings before anything is stored", () => {
  assert.match(cleanTrackerConfig("clickup", { token: "pk_1", listId: "abc" }).error, /list ID/);
  assert.match(cleanTrackerConfig("clickup", { listId: "12" }).error, /Fill in token/);
  assert.equal(cleanTrackerConfig("clickup", { token: "pk_1", listId: "901" }).config.listId, "901");
  assert.match(cleanTrackerConfig("trello", { ...TRELLO, key: "short" }).error, /API key/);
  assert.match(cleanTrackerConfig("trello", { ...TRELLO, token: 'x" y' }).error, /token/);
  assert.match(cleanTrackerConfig("trello", { ...TRELLO, listId: "nope" }).error, /list ID/);
  assert.ok(cleanTrackerConfig("trello", TRELLO).config);
  assert.match(cleanTrackerConfig("monday", { token: "m", boardId: "b1" }).error, /board ID/);
  assert.equal(cleanTrackerConfig("monday", { token: "m", boardId: "123" }).config.groupId, "");
  assert.match(cleanTrackerConfig("monday", { token: "m", boardId: "123", groupId: "a b" }).error, /group ID/);
  const notion = cleanTrackerConfig("notion", {
    token: "ntn_x",
    databaseId: "https://www.notion.so/acme/SEO-0123456789abcdef0123456789ABCDEF?v=1"
  }).config;
  assert.equal(notion.databaseId, "0123456789abcdef0123456789abcdef");
  assert.equal(notion.titleProperty, "Name");
  assert.equal(
    cleanTrackerConfig("notion", { token: "t", databaseId: "01234567-89ab-cdef-0123-456789abcdef" }).config.databaseId,
    "0123456789abcdef0123456789abcdef"
  );
  assert.match(cleanTrackerConfig("notion", { token: "t", databaseId: "nope" }).error, /Notion database/);
  assert.match(cleanTrackerConfig("bitbucket", {}).error, /ClickUp, Trello, monday\.com, Notion or HubSpot/);
  assert.equal(trackerLabel("monday", { boardId: "9", groupId: "topics" }), "board 9 topics");
});

test("ClickUp gets a task in the list with a markdown description", async () => {
  const { calls, result } = await send("clickup", { token: "pk_1", listId: "901" }, 200, {
    id: "86abc",
    url: "https://app.clickup.com/t/86abc"
  });
  assert.equal(calls[0].url, "https://api.clickup.com/api/v2/list/901/task");
  assert.equal(calls[0].init.headers.authorization, "pk_1");
  assert.equal(calls[0].body.name, "[SEO] Missing title tag on home");
  assert.match(calls[0].body.markdown_content, /\*\*How to fix it\*\*/);
  assert.equal(calls[0].body.priority, 3);
  assert.deepEqual(result, { ok: true, url: "https://app.clickup.com/t/86abc", key: "86abc" });
  assert.equal(
    trackerResult("clickup", 401, { err: "Token invalid", ECODE: "OAUTH_025" }).error,
    "ClickUp: Token invalid"
  );
});

test("Trello gets a card at the top of the list", async () => {
  const { calls, result } = await send("trello", TRELLO, 200, {
    id: "x",
    idShort: 42,
    shortUrl: "https://trello.com/c/AbC"
  });
  assert.equal(calls[0].url, "https://api.trello.com/1/cards");
  assert.equal(
    calls[0].init.headers.authorization,
    `OAuth oauth_consumer_key="${TRELLO.key}", oauth_token="${TRELLO.token}"`
  );
  assert.equal(calls[0].body.idList, TRELLO.listId);
  assert.equal(calls[0].body.pos, "top");
  assert.deepEqual(result, { ok: true, url: "https://trello.com/c/AbC", key: "#42" });
  assert.equal(trackerResult("trello", 401, {}).error, "Trello: answered 401");
});

test("monday.com gets an item, then the details as an update", async () => {
  const config = { token: "m", boardId: "123", groupId: "topics" };
  const { calls, result } = await send("monday", config, 200, {
    data: { create_item: { id: "555", url: "https://acme.monday.com/boards/123/pulses/555" } }
  });
  assert.equal(calls[0].url, "https://api.monday.com/v2");
  assert.equal(calls[0].init.headers["api-version"], MONDAY_API_VERSION);
  assert.equal(calls[0].init.headers.authorization, "m");
  assert.deepEqual(calls[0].body.variables, { board: "123", group: "topics", name: "[SEO] Missing title tag on home" });
  assert.match(calls[0].body.query, /create_item\(board_id: \$board, group_id: \$group/);
  assert.equal(result.url, "https://acme.monday.com/boards/123/pulses/555");
  assert.equal(result.key, "555");
  const update = trackerFollowUp("monday", config, result, ITEM, REPORT);
  const body = JSON.parse(update.init.body);
  assert.match(body.query, /create_update/);
  assert.equal(body.variables.item, "555");
  assert.match(body.variables.body, /No &lt;title&gt; in the HTML\./);
  assert.match(body.variables.body, /<br>/);
  assert.equal(trackerFollowUp("github", {}, { id: "1" }, ITEM), null);
  assert.equal(
    trackerResult("monday", 200, { errors: [{ message: "Board not found" }] }).error,
    "monday.com: Board not found"
  );
  assert.equal(trackerResult("monday", 401, { error_message: "Not authenticated" }).ok, false);
});

test("Notion gets a page in the database with headings, code and a link back", async () => {
  const config = { token: "ntn_x", databaseId: "0123456789abcdef0123456789abcdef", titleProperty: "Task" };
  const { calls, result } = await send("notion", config, 200, { id: "page-1", url: "https://www.notion.so/page-1" });
  assert.equal(calls[0].url, "https://api.notion.com/v1/pages");
  assert.equal(calls[0].init.headers["notion-version"], NOTION_API_VERSION);
  assert.equal(calls[0].init.headers.authorization, "Bearer ntn_x");
  assert.deepEqual(calls[0].body.parent, { database_id: config.databaseId });
  assert.equal(calls[0].body.properties.Task.title[0].text.content, "[SEO] Missing title tag on home");
  const types = calls[0].body.children.map((block) => block.type);
  assert.ok(types.includes("heading_3"));
  assert.ok(types.includes("code"));
  const last = calls[0].body.children.at(-1).paragraph.rich_text[0];
  assert.equal(last.text.link.url, REPORT);
  assert.deepEqual(result, { ok: true, url: "https://www.notion.so/page-1", key: "page-1" });
  assert.equal(
    trackerResult("notion", 404, { object: "error", message: "Could not find database" }).error,
    "Notion: Could not find database"
  );
});

test("Notion blocks stay inside the API limits", () => {
  const long = notionBlocks(`${"x".repeat(4500)}\n${Array.from({ length: 150 }, (_, i) => `line ${i}`).join("\n")}`);
  assert.equal(long.length, 100);
  assert.deepEqual(
    long[0].paragraph.rich_text.map((part) => part.text.content.length),
    [2000, 2000, 500]
  );
});

test("HubSpot gets a task with a safe HTML body, a due date and an owner", async () => {
  const token = ["pat", "eu1", "not-a-real-token"].join("-");
  assert.match(cleanTrackerConfig("hubspot", { token: "x", portalId: "1" }).error, /pat-/);
  assert.match(cleanTrackerConfig("hubspot", { token, portalId: "acme" }).error, /account ID/);
  assert.match(cleanTrackerConfig("hubspot", { token, portalId: "1", ownerId: "me" }).error, /owner ID/);
  const config = cleanTrackerConfig("hubspot", { token, portalId: "4410", ownerId: "77" }).config;
  assert.equal(trackerLabel("hubspot", config), "account 4410 owner 77");
  const now = Date.UTC(2026, 11, 5);
  const { url, init } = trackerRequest("hubspot", config, { ...ITEM, severity: "critical" }, REPORT, now);
  const body = JSON.parse(init.body).properties;
  assert.equal(url, "https://api.hubapi.com/crm/v3/objects/tasks");
  assert.equal(init.headers.authorization, `Bearer ${token}`);
  assert.equal(body.hs_timestamp, "2026-12-12T00:00:00.000Z");
  assert.equal(body.hs_task_subject, "[SEO] Missing title tag on home");
  assert.equal(body.hs_task_priority, "HIGH");
  assert.equal(body.hubspot_owner_id, "77");
  assert.match(body.hs_task_body, /<p><strong>How to fix it<\/strong><\/p>/);
  assert.match(body.hs_task_body, /<pre>&lt;title&gt;Shop&lt;\/title&gt;<\/pre>/);
  assert.match(body.hs_task_body, /<a href="https:\/\/seofixkit\.com\/beta\/reports\/r1">Open the report<\/a>/);
  assert.doesNotMatch(body.hs_task_body, /<title>/);
  const unowned = JSON.parse(trackerRequest("hubspot", { ...config, ownerId: "" }, ITEM).init.body).properties;
  assert.equal(unowned.hubspot_owner_id, undefined);
  assert.equal(unowned.hs_task_priority, "MEDIUM");
  assert.deepEqual(trackerResult("hubspot", 201, { id: "901" }, config), {
    ok: true,
    url: "https://app.hubspot.com/tasks/4410/view/all/task/901",
    key: "Task 901"
  });
  assert.equal(
    trackerResult("hubspot", 401, { message: "Authentication credentials not found." }, config).error,
    "HubSpot: Authentication credentials not found."
  );
});

test("an Asana error shows Asana's message, not [object Object]", () => {
  const payload = { errors: [{ message: "project: Not a recognized ID: 123", help: "For more information" }] };
  assert.equal(trackerResult("asana", 400, payload).error, "Asana: project: Not a recognized ID: 123");
  assert.equal(
    trackerResult("jira", 400, { errorMessages: [], errors: { summary: "Field 'summary' is required." } }).error,
    "Jira: Field 'summary' is required."
  );
});
