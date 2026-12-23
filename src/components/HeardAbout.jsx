import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { apiErrorMessage, apiRequest } from "../api.js";
import StatusMessage from "../StatusMessage.jsx";
import "./heard-about.css";

const QUERY_KEY = ["heard-about"];

async function fetchHeardAbout() {
  const { response, payload } = await apiRequest("/api/account/heard-about", { credentials: "include" });
  if (!response.ok) throw new Error(apiErrorMessage(payload, "Couldn't load this question.", ["error"]));
  return payload;
}

async function saveHeardAbout(answer) {
  const { response, payload } = await apiRequest("/api/account/heard-about", {
    method: "POST",
    credentials: "include",
    body: answer
  });
  if (!response.ok) throw new Error(apiErrorMessage(payload, "Couldn't save your answer.", ["error"]));
  return payload;
}

export default function HeardAbout({ on }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [source, setSource] = useState("");
  const [other, setOther] = useState("");
  const query = useQuery({ queryKey: QUERY_KEY, queryFn: fetchHeardAbout, staleTime: Infinity, retry: false });
  const save = useMutation({
    mutationFn: saveHeardAbout,
    onSuccess: (payload) =>
      queryClient.setQueryData(QUERY_KEY, (current) => ({
        ...(typeof current === "object" ? current : {}),
        ask: false,
        answer: payload.answer,
        thanked: true
      }))
  });
  if (query.data?.thanked && query.data.answer?.source !== "skipped") {
    return <p className="heard-about-thanks">Thanks, that helps us.</p>;
  }
  if (!query.data?.ask) return null;
  const submit = (event) => {
    event.preventDefault();
    if (source) save.mutate({ source, other, on });
  };
  return (
    <form aria-label="How did you hear about us?" className="heard-about" onSubmit={submit}>
      <label htmlFor={`${id}-source`}>How did you hear about us?</label>
      <select id={`${id}-source`} onChange={(event) => setSource(event.target.value)} value={source}>
        <option value="">Pick one (optional)</option>
        {query.data.choices.map((choice) => (
          <option key={choice.key} value={choice.key}>
            {choice.label}
          </option>
        ))}
      </select>
      {source === "other" && (
        <input
          aria-label="Where did you hear about us?"
          maxLength={120}
          onChange={(event) => setOther(event.target.value)}
          placeholder="Where?"
          type="text"
          value={other}
        />
      )}
      <button className="app-button-secondary" disabled={!source || save.isPending} type="submit">
        Save
      </button>
      <button
        className="text-button"
        disabled={save.isPending}
        onClick={() => save.mutate({ source: "skipped", on })}
        type="button"
      >
        Skip
      </button>
      {save.isError && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
    </form>
  );
}
