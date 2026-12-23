import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addTrial,
  dropTrial,
  HOSTS,
  PAGES_TARGET,
  toPages,
  toWorker,
  TRIAL_HOST
} from "../server/front-door-cutover.mjs";

function fakeCloudflare({ pagesStatus = "active" } = {}) {
  const state = {
    worker: HOSTS.map((hostname, i) => ({ id: `w${i}`, hostname })),
    pages: [],
    records: [
      ...HOSTS.map((name, i) => ({ id: `r${i}`, type: "AAAA", name, content: "100::", worker: true })),
      { id: "mx", type: "MX", name: HOSTS[0], content: "route1.mx.cloudflare.net" },
      { id: "txt", type: "TXT", name: HOSTS[0], content: "v=spf1 include:_spf.mx.cloudflare.net ~all" }
    ]
  };
  let next = 0;
  const api = {
    workerDomains: async () => state.worker,
    addWorkerDomain: async (hostname) => {
      state.worker.push({ id: `w${++next}`, hostname });
      state.records.push({ id: `wr${next}`, type: "AAAA", name: hostname, content: "100::", worker: true });
    },
    dropWorkerDomain: async (id) => {
      const domain = state.worker.find((d) => d.id === id);
      state.worker = state.worker.filter((d) => d.id !== id);
      state.records = state.records.filter((r) => !(r.worker && r.name === domain.hostname));
    },
    pagesDomains: async () => state.pages.map((name) => ({ name })),
    pagesDomain: async (name) => ({ name, status: pagesStatus }),
    addPagesDomain: async (name) => state.pages.push(name),
    retryPagesDomain: async () => {},
    dropPagesDomain: async (name) => {
      state.pages = state.pages.filter((n) => n !== name);
    },
    records: async (_zone, name) => state.records.filter((r) => r.name === name),
    addCname: async (_zone, name) =>
      state.records.push({ id: `c${++next}`, type: "CNAME", name, content: PAGES_TARGET }),
    dropRecord: async (_zone, id) => {
      state.records = state.records.filter((r) => r.id !== id);
    }
  };
  return { api, state };
}

const throughPages = async () => new Response("{}", { headers: { "x-front-door": "pages" } });
const direct = async () => new Response("{}");

test("moving to Pages swaps the Worker domains for proxied CNAMEs and leaves mail records alone", async () => {
  const { api, state } = fakeCloudflare();
  assert.equal(await toPages(api, "zone", { fetcher: throughPages, waitMs: 1000, pollMs: 1 }), true);
  assert.deepEqual(state.worker, []);
  assert.deepEqual(state.pages.sort(), [...HOSTS].sort());
  for (const host of HOSTS) {
    const routing = state.records.filter((r) => r.name === host && ["A", "AAAA", "CNAME"].includes(r.type));
    assert.deepEqual(
      routing.map((r) => [r.type, r.content]),
      [["CNAME", PAGES_TARGET]]
    );
  }
  assert.deepEqual(
    state.records.filter((r) => ["MX", "TXT"].includes(r.type)).map((r) => r.id),
    ["mx", "txt"]
  );
});

test("Pages not answering in time reports false, and switching back restores the Worker domains", async () => {
  const { api, state } = fakeCloudflare({ pagesStatus: "pending" });
  assert.equal(await toPages(api, "zone", { fetcher: direct, waitMs: 30, pollMs: 5 }), false);
  await toWorker(api, "zone");
  assert.deepEqual(state.worker.map((d) => d.hostname).sort(), [...HOSTS].sort());
  assert.deepEqual(state.pages, []);
  assert.equal(state.records.filter((r) => r.type === "CNAME").length, 0);
  assert.deepEqual(
    state.records.filter((r) => ["MX", "TXT"].includes(r.type)).map((r) => r.id),
    ["mx", "txt"]
  );
});

test("an active Pages domain that the Worker still answers directly doesn't count as moved", async () => {
  const { api } = fakeCloudflare();
  assert.equal(await toPages(api, "zone", { fetcher: direct, waitMs: 30, pollMs: 5 }), false);
});

test("a leftover A record on a name stops the move instead of being deleted", async () => {
  const { api, state } = fakeCloudflare();
  state.records.push({ id: "own", type: "A", name: HOSTS[1], content: "192.0.2.1" });
  await assert.rejects(toPages(api, "zone", { fetcher: throughPages, waitMs: 30, pollMs: 5 }), /still has A records/);
  assert.ok(state.records.some((r) => r.id === "own"));
});

test("the trial puts only the spare name on Pages and takes it off again, leaving the live names alone", async () => {
  const { api, state } = fakeCloudflare();
  const before = JSON.stringify({ worker: state.worker, records: state.records });
  assert.equal(await addTrial(api, "zone", { fetcher: throughPages, waitMs: 1000, pollMs: 1 }), true);
  assert.deepEqual(state.pages, [TRIAL_HOST]);
  assert.deepEqual(
    state.records.filter((r) => r.name === TRIAL_HOST).map((r) => [r.type, r.content]),
    [["CNAME", PAGES_TARGET]]
  );
  assert.equal(await addTrial(api, "zone", { fetcher: throughPages, waitMs: 1000, pollMs: 1 }), true);
  assert.equal(state.records.filter((r) => r.name === TRIAL_HOST).length, 1);
  await dropTrial(api, "zone");
  assert.deepEqual(state.pages, []);
  assert.equal(JSON.stringify({ worker: state.worker, records: state.records }), before);
});

test("the trial refuses a spare name that already routes somewhere else", async () => {
  const { api, state } = fakeCloudflare();
  state.records.push({ id: "other", type: "A", name: TRIAL_HOST, content: "192.0.2.1" });
  await assert.rejects(addTrial(api, "zone", { fetcher: throughPages, waitMs: 10, pollMs: 1 }), /already has A/);
  assert.deepEqual(state.pages, []);
});
