import { apiErrorMessage, apiRequest } from "../api.js";

async function fetchHeardAbout() {
  const { response, payload } = await apiRequest("/api/account/heard-about", { credentials: "include" });
  if (!response.ok) throw new Error(apiErrorMessage(payload, "Couldn't load this question.", ["error"]));
  return payload;
}

export const heardAboutQuery = {
  queryKey: ["heard-about"],
  queryFn: fetchHeardAbout,
  staleTime: Infinity,
  retry: false,
  retryOnMount: false
};
