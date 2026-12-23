import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../../api.js";
import { Link } from "../../lib/router.jsx";

export default function ProposalFollowUps() {
  const proposals = useQuery({
    queryKey: ["agency", "proposals"],
    queryFn: () => apiFetch("/api/agency/proposals", { fallbackError: "This didn’t load. Try again." }),
    retry: false
  });
  const due = (proposals.data?.proposals || []).filter((row) => row.followUpDue);
  if (!due.length) return null;
  const first = due[0];
  return (
    <section aria-label="Proposals to follow up" className="passkey-line proposal-follow-ups">
      <p>
        {due.length === 1
          ? `Your proposal for ${first.clientName || first.host} passed its next-step date with no answer.`
          : `${due.length} proposals passed their next-step date with no answer.`}{" "}
        <Link className="text-button" to="/beta/agency?tab=proposals">
          Follow up
        </Link>
      </p>
    </section>
  );
}
