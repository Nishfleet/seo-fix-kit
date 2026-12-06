const METHODS = ["get", "post", "put", "patch", "delete"];

export function sdkOperations(spec) {
  const operations = [];
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const method of METHODS) {
      const operation = item[method];
      if (!operation) continue;
      const parameters = [...(item.parameters || []), ...(operation.parameters || [])].map((parameter) =>
        parameter.$ref ? spec.components.parameters[parameter.$ref.split("/").pop()] : parameter
      );
      operations.push({
        id: operation.operationId,
        method: method.toUpperCase(),
        path,
        summary: operation.summary,
        pathParams: parameters.filter((parameter) => parameter.in === "path").map((parameter) => parameter.name),
        queryParams: parameters.filter((parameter) => parameter.in === "query").map((parameter) => parameter.name),
        hasBody: Boolean(operation.requestBody),
        markdown: path.endsWith(".md") || Boolean(operation.responses?.[200]?.content?.["text/csv"])
      });
    }
  }
  return operations;
}

const snake = (name) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

const HEADER = (spec) =>
  `SEO Fix Kit API client ${spec.info.version}. Generated from https://seofixkit.com/openapi.json by server/generate-sdk.js; do not edit by hand.`;

export function javascriptSdk(spec) {
  const methods = sdkOperations(spec).map((operation) => {
    const takesParams = operation.pathParams.length + operation.queryParams.length > 0;
    const args = [...(takesParams ? ["params = {}"] : []), ...(operation.hasBody ? ["body"] : [])].join(", ");
    const path = operation.path.replace(/\{(\w+)\}/g, (_, name) => `\${encodeURIComponent(need(params, "${name}"))}`);
    const options = [
      ...(operation.hasBody ? ["body"] : []),
      ...(operation.queryParams.length ? [`query: pick(params, ${JSON.stringify(operation.queryParams)})`] : []),
      ...(operation.markdown ? ["text: true"] : [])
    ];
    return `  ${operation.id}(${args}) {
    return this.request("${operation.method}", \`${path}\`${options.length ? `, { ${options.join(", ")} }` : ""});
  }`;
  });
  return `export const SDK_INFO = ${JSON.stringify(HEADER(spec))};

export class SeoFixKitError extends Error {
  constructor(status, body) {
    super(body?.error || body?.message || \`SEO Fix Kit API request failed with status \${status}\`);
    this.name = "SeoFixKitError";
    this.status = status;
    this.code = body?.code;
    this.body = body;
  }
}

const need = (params, name) => {
  if (params[name] === undefined || params[name] === null || params[name] === "") throw new TypeError(\`\${name} is required\`);
  return params[name];
};

const pick = (params, names) =>
  Object.fromEntries(names.filter((name) => params[name] !== undefined).map((name) => [name, params[name]]));

export class SeoFixKit {
  constructor({ apiKey, baseUrl = "https://seofixkit.com", fetch: fetchImpl = globalThis.fetch } = {}) {
    if (!apiKey) throw new TypeError("apiKey is required: create one under Alerts & API in SEO Fix Kit");
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\\/$/, "");
    this.fetch = fetchImpl;
  }

  async request(method, path, { body, query, text } = {}) {
    const url = new URL(this.baseUrl + path);
    for (const [key, value] of Object.entries(query || {})) url.searchParams.set(key, String(value));
    const response = await this.fetch(url, {
      method,
      headers: {
        authorization: \`Bearer \${this.apiKey}\`,
        accept: text ? "text/markdown" : "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const raw = await response.text();
    let parsed = raw;
    if (!text) {
      try {
        parsed = raw ? JSON.parse(raw) : null;
      } catch {
        parsed = { error: raw };
      }
    }
    if (!response.ok) throw new SeoFixKitError(response.status, typeof parsed === "string" ? { error: parsed } : parsed);
    return parsed;
  }

${methods.join("\n\n")}
}
`;
}

export function pythonSdk(spec) {
  const methods = sdkOperations(spec).map((operation) => {
    const path = operation.path.replace(/\{(\w+)\}/g, (_, name) => `{_need(params, '${name}')}`);
    const query = operation.queryParams.length
      ? `_pick(params, ${JSON.stringify(operation.queryParams).replace(/"/g, "'")})`
      : "None";
    const takesParams = operation.pathParams.length + operation.queryParams.length > 0;
    return `    def ${snake(operation.id)}(self${takesParams ? ", params=None" : ""}${operation.hasBody ? ", body=None" : ""}):
        """${operation.summary}. ${operation.method} ${operation.path}"""
${takesParams ? "        params = params or {}\n" : ""}        return self.request("${operation.method}", f"${path}", body=${operation.hasBody ? "body" : "None"}, query=${query}${operation.markdown ? ", text=True" : ""})`;
  });
  return `"""${HEADER(spec)}"""

import json
import urllib.error
import urllib.parse
import urllib.request

__all__ = ["SeoFixKit", "SeoFixKitError"]


class SeoFixKitError(Exception):
    def __init__(self, status, body):
        message = (body or {}).get("error") or (body or {}).get("message") or f"SEO Fix Kit API request failed with status {status}"
        super().__init__(message)
        self.status = status
        self.code = (body or {}).get("code")
        self.body = body


def _need(params, name):
    value = params.get(name)
    if value is None or value == "":
        raise TypeError(f"{name} is required")
    return urllib.parse.quote(str(value), safe="")


def _pick(params, names):
    return {name: params[name] for name in names if params.get(name) is not None}


class SeoFixKit:
    def __init__(self, api_key, base_url="https://seofixkit.com", timeout=60):
        if not api_key:
            raise TypeError("api_key is required: create one under Alerts & API in SEO Fix Kit")
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    def request(self, method, path, body=None, query=None, text=False):
        url = self.base_url + path
        if query:
            url += "?" + urllib.parse.urlencode({key: str(value) for key, value in query.items()})
        headers = {"Authorization": f"Bearer {self.api_key}", "Accept": "text/markdown" if text else "application/json"}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                raw = response.read().decode()
        except urllib.error.HTTPError as error:
            raw = error.read().decode()
            try:
                parsed = json.loads(raw)
            except ValueError:
                parsed = {"error": raw}
            raise SeoFixKitError(error.code, parsed) from None
        if text:
            return raw
        return json.loads(raw) if raw else None

${methods.join("\n\n")}
`;
}
