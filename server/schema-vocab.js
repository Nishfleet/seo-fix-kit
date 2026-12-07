import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export const SCHEMA_VOCAB_FILE = fileURLToPath(new URL("../shared/schema-vocab.json", import.meta.url));
export const SCHEMA_RELEASE = "30.1";
const REPO = "https://raw.githubusercontent.com/schemaorg/schemaorg/main";
const releaseUrl = (release) => `${REPO}/data/releases/${release}/schemaorg-current-https.jsonld`;

const ids = (value) =>
  (Array.isArray(value) ? value : value ? [value] : [])
    .map((item) => String(item?.["@id"] || item || ""))
    .filter((id) => id.startsWith("schema:"))
    .map((id) => id.slice(7));

export function compactVocab(graph = [], release = SCHEMA_RELEASE) {
  const types = {};
  const properties = {};
  const members = {};
  const dataTypes = [];
  const kinds = (node) => (Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]]).map(String);
  for (const node of graph) {
    const id = String(node["@id"] || "");
    if (!id.startsWith("schema:")) continue;
    const name = id.slice(7);
    const nodeKinds = kinds(node);
    if (nodeKinds.includes("schema:DataType")) dataTypes.push(name);
    if (nodeKinds.includes("rdfs:Class")) types[name] = ids(node["rdfs:subClassOf"]).join(",");
    else if (nodeKinds.includes("rdf:Property")) {
      const superseded = ids(node["schema:supersededBy"])[0] || "";
      properties[name] = [
        ids(node["schema:domainIncludes"]).join(","),
        ids(node["schema:rangeIncludes"]).join(","),
        ...(superseded ? [superseded] : [])
      ];
    } else {
      const enumeration = nodeKinds.find((kind) => kind.startsWith("schema:"));
      if (enumeration) members[name] = enumeration.slice(7);
    }
  }
  return { release, dataTypes: dataTypes.sort(), types, properties, members };
}

async function download(url) {
  // eslint-disable-next-line no-restricted-globals -- fixed vendor host: the Schema.org repository on GitHub
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.text();
}

export async function latestRelease() {
  const release = JSON.parse(await download(`${REPO}/versions.json`)).schemaversion;
  if (!/^\d+\.\d+$/.test(String(release || ""))) throw new Error(`Unexpected Schema.org version "${release}"`);
  return release;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [local, localRelease = SCHEMA_RELEASE] = process.argv.slice(2);
  const release = local ? localRelease : await latestRelease();
  const text = local ? await readFile(local, "utf8") : await download(releaseUrl(release));
  const vocab = compactVocab(JSON.parse(text)["@graph"], release);
  await writeFile(SCHEMA_VOCAB_FILE, `${JSON.stringify(vocab)}\n`);
  console.log(
    `schema-vocab.json (Schema.org ${release}): ${Object.keys(vocab.types).length} types, ${Object.keys(vocab.properties).length} properties, ${Object.keys(vocab.members).length} enumeration members`
  );
}
