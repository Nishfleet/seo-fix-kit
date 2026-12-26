import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiFetch } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { busyControl } from "../../lib/busy-control.js";

const profilePath = (host) => `/api/sites/${encodeURIComponent(host)}/profile`;

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

export default function BusinessSizeQuestion({ siteUrl }) {
  const host = hostOf(siteUrl);
  const profile = useQuery({
    queryKey: ["site-profile", host],
    queryFn: () => apiFetch(profilePath(host), { fallbackError: "Couldn't load the business size." }),
    enabled: Boolean(host)
  });
  const [choice, setChoice] = useState(/** @type {string | null} */ (null));
  const save = useMutation({
    mutationFn: (/** @type {string} */ size) =>
      apiFetch(profilePath(host), {
        method: "PUT",
        body: { business_size: size },
        fallbackError: "The business size wasn't saved. Try again."
      })
  });
  if (!host || profile.isPending || profile.isError) return null;
  const sizes = profile.data.business_sizes || {};
  const value = choice ?? profile.data.business_size ?? "";
  return (
    <div className="business-size-question">
      <label htmlFor={`business-size-${host}`}>How big is the business behind {host}?</label>
      <select
        {...busyControl(save.isPending)}
        id={`business-size-${host}`}
        onChange={(event) => {
          setChoice(event.target.value);
          save.mutate(event.target.value);
        }}
        value={value}
      >
        <option value="">Choose one</option>
        {Object.entries(sizes).map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
      {save.isSuccess && <StatusMessage tone="success">Saved. The next audit of this site uses it.</StatusMessage>}
      {save.isError && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
    </div>
  );
}
