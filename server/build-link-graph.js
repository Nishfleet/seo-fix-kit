import {
  createReadStream,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
  writeSync,
  closeSync
} from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { createGunzip, gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import {
  LINK_GRAPH_MANIFEST_KEY,
  LINK_GRAPH_PREFIX,
  LINK_GRAPH_SHARDS,
  LINK_GRAPH_TOP_REFS,
  authorityScore,
  indexKey,
  packKey,
  reverseDomain,
  shardOf
} from "../shared/link-graph.js";

const CC_BASE = "https://data.commoncrawl.org/projects/hyperlinkgraph";
const KEEP_CAP = 120;
const STRONG_SOURCE = 25;
const GROUPS = 256;
const PACK_BYTES = 90 * 1024 * 1024;

async function gunzipLines(source, onLine) {
  const input = /^https?:\/\//.test(source) ? Readable.fromWeb((await fetchOk(source)).body) : createReadStream(source);
  const stream = input.pipe(createGunzip());
  let rest = "";
  for await (const chunk of stream) {
    const text = rest + chunk.toString("utf8");
    const lines = text.split("\n");
    rest = lines.pop() || "";
    for (const line of lines) if (line) onLine(line);
  }
  if (rest) onLine(rest);
}

async function gunzipEdges(source, onEdge) {
  const input = /^https?:\/\//.test(source) ? Readable.fromWeb((await fetchOk(source)).body) : createReadStream(source);
  let a = 0;
  let b = 0;
  let field = 0;
  let digits = false;
  for await (const chunk of input.pipe(createGunzip())) {
    for (let i = 0; i < chunk.length; i += 1) {
      const c = chunk[i];
      if (c >= 48 && c <= 57) {
        if (field === 0) a = a * 10 + (c - 48);
        else b = b * 10 + (c - 48);
        digits = true;
      } else if (c === 10) {
        if (field === 1 && digits) onEdge(a, b);
        a = b = field = 0;
        digits = false;
      } else if (digits && field === 0) {
        field = 1;
        digits = false;
      }
    }
  }
  if (field === 1 && digits) onEdge(a, b);
}

export async function fetchOk(url, init) {
  for (let attempt = 1; ; attempt += 1) {
    // eslint-disable-next-line no-restricted-globals -- fixed hosts: data.commoncrawl.org and api.cloudflare.com
    const response = await fetch(url, init);
    if (response.ok) return response;
    if (attempt >= 4 || response.status < 500) throw new Error(`${url}: HTTP ${response.status}`);
    await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
  }
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function releaseCandidates(now = new Date(), back = 8) {
  const names = [];
  for (let step = 0; step < back; step += 1) {
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - step, 1));
    const months = [2, 1, 0].map((ago) => new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - ago, 1)));
    const firstYear = months[0].getUTCFullYear();
    const lastYear = months[2].getUTCFullYear();
    const years = firstYear === lastYear ? `${lastYear}` : `${firstYear}-${String(lastYear).slice(2)}`;
    names.push(`cc-main-${years}-${months.map((month) => MONTHS[month.getUTCMonth()]).join("-")}`);
  }
  return names;
}

export async function latestRelease({ now = new Date(), fetchImpl = fetchOk } = {}) {
  for (const release of releaseCandidates(now)) {
    const found = await fetchImpl(`${CC_BASE}/${release}/domain/${release}-domain-vertices.txt.gz`, {
      method: "HEAD"
    }).then(
      () => true,
      () => false
    );
    if (found) return release;
  }
  return "";
}

class NameTable {
  constructor() {
    this.bytes = Buffer.alloc(64 * 1024 * 1024);
    this.used = 0;
    this.offsets = new Uint32Array(1 << 20);
    this.count = 0;
  }
  add(name) {
    const needed = Buffer.byteLength(name);
    if (this.used + needed > this.bytes.length) {
      const grown = Buffer.allocUnsafe(Math.max(Math.ceil(this.bytes.length * 1.5), this.used + needed));
      this.bytes.copy(grown, 0, 0, this.used);
      this.bytes = grown;
    }
    if (this.count + 2 > this.offsets.length) {
      const grown = new Uint32Array(this.offsets.length * 2);
      grown.set(this.offsets);
      this.offsets = grown;
    }
    this.offsets[this.count] = this.used;
    this.used += this.bytes.write(name, this.used);
    this.count += 1;
    this.offsets[this.count] = this.used;
  }
  rev(id) {
    return this.bytes.toString("utf8", this.offsets[id], this.offsets[id + 1]);
  }
  domain(id) {
    return reverseDomain(this.rev(id));
  }

  find(name) {
    const key = Buffer.from(name);
    let low = 0;
    let high = this.count - 1;
    while (low <= high) {
      const mid = (low + high) >>> 1;
      const cmp = Buffer.compare(this.bytes.subarray(this.offsets[mid], this.offsets[mid + 1]), key);
      if (cmp === 0) return mid;
      if (cmp < 0) low = mid + 1;
      else high = mid - 1;
    }
    return -1;
  }
}

export async function buildLinkGraph({ vertices, edges, ranks, release, out, log = console.log }) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, "groups"), { recursive: true });

  const names = new NameTable();
  await gunzipLines(vertices, (line) => {
    if (line.startsWith("#")) return;
    const [id, rev] = line.split("\t");
    if (Number(id) !== names.count) throw new Error(`vertices out of order at id ${id}`);
    names.add(rev);
  });
  const total = names.count;
  log(`vertices: ${total}`);

  const harmonic = new Uint32Array(total);
  const pagerank = new Uint32Array(total);
  let columns = { hc: 0, pr: 2, name: 4 };
  let ranked = 0;
  await gunzipLines(ranks, (line) => {
    const cells = line.split("\t");
    if (line.startsWith("#")) {
      const header = cells.map((cell) => cell.replace(/^#/, ""));
      columns = {
        hc: Math.max(0, header.indexOf("harmonicc_pos")),
        pr: Math.max(0, header.indexOf("pr_pos")),
        name: Math.max(
          0,
          header.findIndex((cell) => /_rev$/.test(cell))
        )
      };
      return;
    }
    const id = names.find(cells[columns.name]);
    if (id < 0) return;
    harmonic[id] = Number(cells[columns.hc]) || 0;
    pagerank[id] = Number(cells[columns.pr]) || 0;
    ranked += 1;
  });
  const authority = new Uint8Array(total);
  for (let id = 0; id < total; id += 1) authority[id] = authorityScore(harmonic[id], pagerank[id], ranked || total);
  log(`ranked: ${ranked}`);

  const inDegree = new Uint32Array(total);
  let edgeCount = 0;
  await gunzipEdges(edges, (from, to) => {
    if (from === to || to >= total) return;
    inDegree[to] += 1;
    edgeCount += 1;
  });
  log(`edges: ${edgeCount}`);

  const shardOfId = new Uint16Array(total);
  for (let id = 0; id < total; id += 1) shardOfId[id] = shardOf(names.domain(id));

  const kept = new Uint8Array(total);
  const groupFiles = Array.from({ length: GROUPS }, (_, group) => openSync(join(out, "groups", `${group}.bin`), "w"));
  const buffers = Array.from({ length: GROUPS }, () => ({ data: new Uint32Array(16384), used: 0 }));
  const flush = (group) => {
    const buffer = buffers[group];
    writeSync(groupFiles[group], Buffer.from(buffer.data.buffer, 0, buffer.used * 4));
    buffer.used = 0;
  };
  await gunzipEdges(edges, (from, to) => {
    if (from === to || to >= total || from >= total || kept[to] >= KEEP_CAP) return;
    if (inDegree[to] > KEEP_CAP && authority[from] < STRONG_SOURCE) return;
    kept[to] += 1;
    const group = shardOfId[to] % GROUPS;
    const buffer = buffers[group];
    buffer.data[buffer.used++] = to;
    buffer.data[buffer.used++] = from;
    if (buffer.used === buffer.data.length) flush(group);
  });
  for (let group = 0; group < GROUPS; group += 1) {
    flush(group);
    closeSync(groupFiles[group]);
  }

  const shardStart = new Uint32Array(LINK_GRAPH_SHARDS + 1);
  for (let id = 0; id < total; id += 1) if (inDegree[id]) shardStart[shardOfId[id] + 1] += 1;
  for (let shard = 0; shard < LINK_GRAPH_SHARDS; shard += 1) shardStart[shard + 1] += shardStart[shard];
  const byShard = new Uint32Array(shardStart[LINK_GRAPH_SHARDS]);
  const fill = shardStart.slice(0, LINK_GRAPH_SHARDS);
  for (let id = 0; id < total; id += 1) if (inDegree[id]) byShard[fill[shardOfId[id]]++] = id;

  const index = new DataView(new ArrayBuffer(LINK_GRAPH_SHARDS * 12));
  let pack = 0;
  let packOffset = 0;
  let packFile = openSync(join(out, `pack-${String(pack).padStart(4, "0")}.bin`), "w");
  let emitted = 0;
  for (let group = 0; group < GROUPS; group += 1) {
    const raw = readFileSync(join(out, "groups", `${group}.bin`));
    const pairs = new Uint32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
    const refs = new Map();
    for (let i = 0; i < pairs.length; i += 2) {
      const list = refs.get(pairs[i]);
      if (list) list.push(pairs[i + 1]);
      else refs.set(pairs[i], [pairs[i + 1]]);
    }
    for (let shard = group; shard < LINK_GRAPH_SHARDS; shard += GROUPS) {
      const entries = {};
      for (let i = shardStart[shard]; i < shardStart[shard + 1]; i += 1) {
        const id = byShard[i];
        const top = (refs.get(id) || [])
          .sort((a, b) => authority[b] - authority[a] || a - b)
          .slice(0, LINK_GRAPH_TOP_REFS)
          .map((source) => [names.domain(source), authority[source]]);
        entries[names.domain(id)] = [authority[id], inDegree[id], harmonic[id], top];
        emitted += 1;
      }
      const body = gzipSync(JSON.stringify(entries));
      if (packOffset && packOffset + body.length > PACK_BYTES) {
        closeSync(packFile);
        pack += 1;
        packOffset = 0;
        packFile = openSync(join(out, `pack-${String(pack).padStart(4, "0")}.bin`), "w");
      }
      writeSync(packFile, body);
      index.setUint32(shard * 12, pack, true);
      index.setUint32(shard * 12 + 4, packOffset, true);
      index.setUint32(shard * 12 + 8, body.length, true);
      packOffset += body.length;
    }
    rmSync(join(out, "groups", `${group}.bin`));
  }
  closeSync(packFile);
  rmSync(join(out, "groups"), { recursive: true, force: true });
  writeFileSync(join(out, "index.bin"), new Uint8Array(index.buffer));
  const manifest = {
    release,
    builtAt: new Date().toISOString(),
    source: `${CC_BASE}/${release}/domain/`,
    domains: total,
    ranked,
    edges: edgeCount,
    emitted,
    packs: pack + 1,
    shards: LINK_GRAPH_SHARDS,
    topRefs: LINK_GRAPH_TOP_REFS
  };
  writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  log(`emitted ${emitted} domains in ${pack + 1} packs`);
  return manifest;
}

export async function uploadLinkGraph({ out, manifest, accountId, token, bucket }) {
  const put = (key, body, type = "application/octet-stream") =>
    fetchOk(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${bucket}/objects/${encodeURIComponent(key)}`,
      { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": type }, body }
    );
  for (let pack = 0; pack < manifest.packs; pack += 1) {
    await put(packKey(manifest.release, pack), readFileSync(join(out, `pack-${String(pack).padStart(4, "0")}.bin`)));
  }
  await put(indexKey(manifest.release), readFileSync(join(out, "index.bin")));
  const json = JSON.stringify(manifest);
  await put(`${LINK_GRAPH_PREFIX}/${manifest.release}/manifest.json`, json, "application/json");
  await put(LINK_GRAPH_MANIFEST_KEY, json, "application/json");
}

function argValue(args, name) {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : "";
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const args = process.argv.slice(2);
  const asked = argValue(args, "release");
  const release = !asked || asked === "latest" ? await latestRelease() : asked;
  if (!asked || asked === "latest") console.log(release ? `latest release: ${release}` : "no recent release found");
  if (!/^cc-main-[a-z0-9-]+$|^test[a-z0-9-]*$/.test(release)) {
    console.error("--release must be a Common Crawl web graph release, like cc-main-2026-may-jun-jul");
    process.exit(1);
  }
  const base = `${CC_BASE}/${release}/domain/${release}-domain`;
  const out = argValue(args, "out") || "link-graph-out";
  const manifest = await buildLinkGraph({
    vertices: argValue(args, "vertices") || `${base}-vertices.txt.gz`,
    edges: argValue(args, "edges") || `${base}-edges.txt.gz`,
    ranks: argValue(args, "ranks") || `${base}-ranks.txt.gz`,
    release,
    out
  });
  if (args.includes("--upload")) {
    const { CLOUDFLARE_ACCOUNT_ID: accountId, CLOUDFLARE_API_TOKEN: token } = process.env;
    if (!accountId || !token) throw new Error("--upload needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN");
    await uploadLinkGraph({
      out,
      manifest,
      accountId,
      token,
      bucket: process.env.LINK_GRAPH_BUCKET || "seofixkit-reports"
    });
    console.log(`published ${release}`);
  }
}
