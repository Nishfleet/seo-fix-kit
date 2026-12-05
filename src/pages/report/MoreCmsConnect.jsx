import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { queryKeys } from "../../lib/queries.js";
import { connectCmsWithToken, startCmsConnection } from "../../lib/requests.js";

const TOKEN_FORMS = {
  ghost: {
    title: "Ghost",
    help: "In Ghost, open Settings, Integrations, Add custom integration, and copy the Admin API key and API URL.",
    fields: [
      { name: "adminUrl", label: "Admin API URL", placeholder: "https://your-site.ghost.io" },
      { name: "adminKey", label: "Admin API key", placeholder: "id:secret", secret: true }
    ]
  },
  contentful: {
    title: "Contentful",
    help: "Create a personal access token under Settings, CMA tokens. We find the slug and SEO fields on each entry, including a linked SEO entry.",
    fields: [
      { name: "spaceId", label: "Space ID", placeholder: "abc123xyz" },
      { name: "environment", label: "Environment", placeholder: "master" },
      { name: "token", label: "Personal access token", placeholder: "CFPAT-…", secret: true }
    ]
  },
  sanity: {
    title: "Sanity",
    help: "Create an Editor token at sanity.io/manage, API, Tokens. We match documents by slug and write their SEO fields.",
    fields: [
      { name: "projectId", label: "Project ID", placeholder: "abc123de" },
      { name: "dataset", label: "Dataset", placeholder: "production" },
      { name: "token", label: "Editor token", placeholder: "sk…", secret: true }
    ]
  }
};

function TokenForm({ provider, reportId }) {
  const queryClient = useQueryClient();
  const form = TOKEN_FORMS[provider];
  const [values, setValues] = useState({});
  const [error, setError] = useState("");
  const connect = useMutation({
    mutationFn: () => connectCmsWithToken(provider, { reportId, ...values }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.cmsFixes(reportId) }),
    onError: (caught) => setError(caught.message)
  });
  return (
    <form
      className="cms-connect-option"
      onSubmit={(event) => {
        event.preventDefault();
        setError("");
        connect.mutate();
      }}
    >
      <h3>{form.title}</h3>
      <p>{form.help}</p>
      {form.fields.map((field) => (
        <div key={field.name}>
          <label htmlFor={`cms-${provider}-${field.name}`}>{field.label}</label>
          <input
            autoComplete="off"
            id={`cms-${provider}-${field.name}`}
            onChange={(event) => setValues((old) => ({ ...old, [field.name]: event.target.value }))}
            placeholder={field.placeholder}
            type={field.secret ? "password" : "text"}
            value={values[field.name] || ""}
          />
        </div>
      ))}
      <button className="app-button" disabled={connect.isPending} type="submit">
        {connect.isPending ? "Checking…" : `Connect ${form.title}`}
      </button>
      {error && (
        <p className="cms-note cms-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function AppButton({ provider, label, help, reportId }) {
  const [error, setError] = useState("");
  const start = useMutation({
    mutationFn: () => startCmsConnection(provider, { reportId }),
    onSuccess: (data) => window.location.assign(data.authorizeUrl),
    onError: (caught) => setError(caught.message)
  });
  return (
    <div className="cms-connect-option">
      <h3>{label}</h3>
      <p>{help}</p>
      <button className="app-button" disabled={start.isPending} onClick={() => start.mutate()} type="button">
        Connect {label}
      </button>
      {error && (
        <p className="cms-note cms-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export default function MoreCmsConnect({ providers, reportId }) {
  return (
    <>
      {["ghost", "contentful", "sanity"]
        .filter((provider) => providers?.[provider])
        .map((provider) => (
          <TokenForm key={provider} provider={provider} reportId={reportId} />
        ))}
      {providers?.hubspot && (
        <AppButton
          help="Approve SEO Fix Kit in HubSpot. We update page titles, meta descriptions, canonicals and head code."
          label="HubSpot"
          provider="hubspot"
          reportId={reportId}
        />
      )}
      {providers?.wix && (
        <AppButton
          help="Add the SEO Fix Kit app to your Wix site. Blog posts and store products update directly; other pages get step-by-step instructions."
          label="Wix"
          provider="wix"
          reportId={reportId}
        />
      )}
    </>
  );
}
