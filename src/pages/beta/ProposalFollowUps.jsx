import { Link } from "../../lib/router.jsx";

/** @param {{ followUps?: { count: number, name: string } | null }} props from the account summary, so the line
 *   arrives with the page */
export default function ProposalFollowUps({ followUps }) {
  if (!followUps?.count) return null;
  return (
    <section aria-label="Proposals to follow up" className="passkey-line proposal-follow-ups">
      <p>
        {followUps.count === 1
          ? `Your proposal for ${followUps.name} passed its next-step date with no answer.`
          : `${followUps.count} proposals passed their next-step date with no answer.`}{" "}
        <Link className="text-button sentence-link" to="/beta/agency?tab=proposals">
          Follow up
        </Link>
      </p>
    </section>
  );
}
