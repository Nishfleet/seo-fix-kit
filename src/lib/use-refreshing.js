import { useEffect, useState } from "react";

export const REFRESHING_DELAY_MS = 400;

/** @param {boolean} fetching whether figures already on screen are being fetched again
 * @returns {boolean} true once that fetch has run for REFRESHING_DELAY_MS, so a quick refetch never flashes "Updating…"
 */
export function useRefreshing(fetching) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!fetching) return undefined;
    const timer = setTimeout(() => setLate(true), REFRESHING_DELAY_MS);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [fetching]);
  return fetching && late;
}
