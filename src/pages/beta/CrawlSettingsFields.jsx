import { CRAWL_USER_AGENTS } from "../../../shared/crawl-settings.js";

export function CrawlSettingsFields({ value, onChange }) {
  const set = (key) => (event) =>
    onChange({ ...value, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value });
  return (
    <fieldset className="crawl-settings">
      <legend>Crawl settings</legend>
      <label htmlFor="crawl-include">Only crawl these paths (one per line)</label>
      <textarea id="crawl-include" onChange={set("include")} placeholder="/blog/*" rows={2} value={value.include} />
      <label htmlFor="crawl-exclude">Skip these paths (one per line)</label>
      <textarea
        id="crawl-exclude"
        onChange={set("exclude")}
        placeholder={"/tag/*\n/cart"}
        rows={2}
        value={value.exclude}
      />
      <p className="field-note">
        Use * as a wildcard. Plain text matches anywhere in the path. Your start page is always checked.
      </p>
      <label htmlFor="crawl-params">URL parameters</label>
      <select id="crawl-params" onChange={set("stripParams")} value={value.stripParams}>
        <option value="none">Keep them</option>
        <option value="all">Ignore all of them</option>
        <option value="listed">Ignore only these…</option>
      </select>
      {value.stripParams === "listed" && (
        <input
          aria-label="Parameters to ignore"
          onChange={set("paramNames")}
          placeholder="utm_source, sort, sessionid"
          value={value.paramNames}
        />
      )}
      <label htmlFor="crawl-agent">Crawl as</label>
      <select id="crawl-agent" onChange={set("userAgent")} value={value.userAgent}>
        {Object.entries(CRAWL_USER_AGENTS).map(([key, agent]) => (
          <option key={key} value={key}>
            {agent.label}
          </option>
        ))}
      </select>
      <label htmlFor="crawl-list">Audit only these URLs (one per line)</label>
      <textarea
        id="crawl-list"
        onChange={set("urlList")}
        placeholder={"https://example.com/pricing\nhttps://example.com/features"}
        rows={3}
        value={value.urlList}
      />
      {value.urlList.trim() && (
        <label className="checkbox-row">
          <input checked={value.followLinks} onChange={set("followLinks")} type="checkbox" /> Also follow links from
          these pages
        </label>
      )}
      <p className="field-note">Up to 500 URLs, all on the site you're auditing.</p>
      <label htmlFor="crawl-username">Password-protected site (staging)</label>
      <div className="crawl-auth-row">
        <input
          aria-label="Username"
          autoComplete="off"
          id="crawl-username"
          onChange={set("username")}
          placeholder="Username"
          value={value.username}
        />
        <input
          aria-label="Password"
          autoComplete="new-password"
          onChange={set("password")}
          placeholder="Password"
          type="password"
          value={value.password}
        />
      </div>
      <p className="field-note">
        For sites behind a browser login box (HTTP basic auth). Encrypted, sent only to this site, and reused by its
        weekly checks.
      </p>
    </fieldset>
  );
}
