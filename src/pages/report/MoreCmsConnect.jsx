import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { queryKeys } from "../../lib/queries.js";
import { connectCmsWithToken, startCmsConnection } from "../../lib/requests.js";
import { useNewLook } from "../../lib/new-look.js";
import { isFieldError, useFieldErrors } from "../../lib/use-field-errors.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";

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
      { name: "environment", optional: true, label: "Environment", placeholder: "master" },
      { name: "token", label: "Personal access token", placeholder: "CFPAT-…", secret: true }
    ]
  },
  sanity: {
    title: "Sanity",
    help: "Create an Editor token at sanity.io/manage, API, Tokens. We match documents by slug and write their SEO fields.",
    fields: [
      { name: "projectId", label: "Project ID", placeholder: "abc123de" },
      { name: "dataset", optional: true, label: "Dataset", placeholder: "production" },
      { name: "token", label: "Editor token", placeholder: "sk…", secret: true }
    ]
  },
  bigcommerce: {
    title: "BigCommerce",
    help: "Create a store-level API account with Products and Content modify access (add both Storefront API Token permissions so large catalogues match each page in one call), then copy the store hash and access token.",
    fields: [
      { name: "storeHash", label: "Store hash", placeholder: "abc123" },
      { name: "token", label: "Access token", placeholder: "Access token", secret: true }
    ]
  },
  magento: {
    title: "Magento",
    help: "Under System, Integrations, add an integration with Catalog and Content access and copy its access token.",
    fields: [
      { name: "baseUrl", label: "Store address", placeholder: "https://shop.example.com" },
      { name: "token", label: "Access token", placeholder: "Access token", secret: true }
    ]
  },
  strapi: {
    title: "Strapi",
    help: "Create an API token with update access under Settings, API Tokens. Entries need a slug field and the shared SEO component.",
    fields: [
      { name: "baseUrl", label: "Strapi address", placeholder: "https://cms.example.com" },
      { name: "collections", label: "Collections", placeholder: "articles, pages" },
      { name: "token", label: "API token", placeholder: "API token", secret: true }
    ]
  },
  storyblok: {
    title: "Storyblok",
    help: "Create a personal access token under My account. Region is eu, us, ca or ap, as shown in your space settings.",
    fields: [
      { name: "spaceId", label: "Space ID", placeholder: "123456" },
      { name: "region", optional: true, label: "Region", placeholder: "eu" },
      { name: "token", label: "Personal access token", placeholder: "Token", secret: true }
    ]
  },
  duda: {
    title: "Duda",
    help: "Use your Duda partner API user and password and the site ID from the editor address.",
    fields: [
      { name: "siteName", label: "Site ID", placeholder: "a1b2c3d4" },
      { name: "user", label: "API user", placeholder: "API user" },
      { name: "password", label: "API password", placeholder: "API password", secret: true }
    ]
  },
  payload: {
    title: "Payload",
    help: "Turn on API keys for your users collection, then copy the key of a user who can edit pages. Documents need a slug field and the SEO plugin's meta fields.",
    fields: [
      { name: "baseUrl", label: "Payload address", placeholder: "https://cms.example.com" },
      { name: "collections", label: "Collections", placeholder: "pages, posts" },
      { name: "authCollection", optional: true, label: "Users collection", placeholder: "users" },
      { name: "token", label: "API key", placeholder: "API key", secret: true }
    ]
  },
  datocms: {
    title: "DatoCMS",
    help: "Create an API token with read and write access under Project settings, API tokens. Models need a slug field and an SEO field.",
    fields: [{ name: "token", label: "API token", placeholder: "API token", secret: true }]
  }
};

function TokenForm({ provider, reportId }) {
  const queryClient = useQueryClient();
  const form = TOKEN_FORMS[provider];
  const [values, setValues] = useState({});
  const newLook = useNewLook();
  const checks = useFieldErrors();
  const fieldId = (name) => `cms-${provider}-${name}`;
  const connect = useMutation({
    mutationFn: () => connectCmsWithToken(provider, { reportId, ...values }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.cmsFixes(reportId) }),
    onError: (caught) => {
      if (!isFieldError(caught)) return;
      const field =
        form.fields.find((item) => item.name === caught.payload?.field) || form.fields.find((item) => item.secret);
      checks.setError(fieldId(field.name), caught.message);
    }
  });
  return (
    <form
      {...checks.formProps}
      className="cms-connect-option"
      onSubmit={checks.guard((event) => {
        event.preventDefault();
        connect.mutate();
      })}
    >
      <h3>{form.title}</h3>
      <p>{form.help}</p>
      {form.fields.map((field) => (
        <div key={field.name}>
          <label htmlFor={fieldId(field.name)}>{field.label}</label>
          <input
            autoComplete="off"
            {...checks.fieldProps(fieldId(field.name), field.label)}
            onChange={(event) => setValues((old) => ({ ...old, [field.name]: event.target.value }))}
            placeholder={field.placeholder}
            required={newLook && !field.optional}
            type={field.secret ? "password" : "text"}
            value={values[field.name] || ""}
          />
          {checks.errorFor(fieldId(field.name))}
        </div>
      ))}
      <BusyButton className="app-button" disabled={connect.isPending} type="submit">
        {connect.isPending ? "Checking…" : <>Connect {form.title}</>}
      </BusyButton>
      {connect.error && !isFieldError(connect.error) && (
        <p className="cms-note cms-error" role="alert">
          {connect.error.message}
        </p>
      )}
    </form>
  );
}

function AppButton({ provider, label, help, reportId }) {
  const start = useMutation({
    mutationFn: () => startCmsConnection(provider, { reportId }),
    onSuccess: (data) => window.location.assign(data.authorizeUrl)
  });
  return (
    <div className="cms-connect-option">
      <h3>{label}</h3>
      <p>{help}</p>
      <BusyButton className="app-button" disabled={start.isPending} onClick={() => start.mutate()} type="button">
        Connect {label}
      </BusyButton>
      {start.error && (
        <p className="cms-note cms-error" role="alert">
          {start.error.message}
        </p>
      )}
    </div>
  );
}

/** @param {{ providers: Record<string, boolean>, reportId: string, pick?: (provider: string) => boolean }} props */
export default function MoreCmsConnect({ providers, reportId, pick = () => true }) {
  return (
    <>
      {Object.keys(TOKEN_FORMS)
        .filter((provider) => providers?.[provider] && pick(provider))
        .map((provider) => (
          <TokenForm key={provider} provider={provider} reportId={reportId} />
        ))}
      {providers?.hubspot && pick("hubspot") && (
        <AppButton
          help="Approve SEO Fix Kit in HubSpot. We update page titles, meta descriptions, canonicals and head code."
          label="HubSpot"
          provider="hubspot"
          reportId={reportId}
        />
      )}
      {providers?.wix && pick("wix") && (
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
