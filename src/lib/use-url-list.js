import { useEffect, useMemo, useRef, useState } from "react";
import { useUrlState } from "./use-url-state.js";

/** @param {string} [key] @returns {[number, (index: number) => void]} the zero-based page of a list, kept as a
 *   one-based ?page= so Back from a row returns to the same page; turning a page adds a history entry */
export function useUrlPage(key = "page") {
  const [raw, setRaw] = useUrlState(key, "1", { push: true });
  const index = Math.max(0, Math.floor(Number(raw) || 1) - 1);
  const setIndex = (next) => setRaw(String(Math.max(0, next) + 1));
  return [index, setIndex];
}

/** @typedef {{ hasNextPage: boolean, isFetchingNextPage: boolean, isError: boolean, isFetchNextPageError: boolean,
 *   isPending: boolean, fetchNextPage: () => unknown }} BatchedList a list fetched in batches */

/** @param {BatchedList} list @param {boolean} short the rows fetched so far do not cover what is on screen: the page
 * the address names, or every row for a search or a re-sort @param {number} asked the first row the address names;
 * asking for another one retries a batch that failed */
function useFetchWhileShort({ hasNextPage, isFetchingNextPage, isError, fetchNextPage }, short, asked) {
  const last = useRef(asked);
  useEffect(() => {
    const again = last.current !== asked;
    last.current = asked;
    if (short && hasNextPage && !isFetchingNextPage && (!isError || again)) fetchNextPage();
  }, [short, asked, hasNextPage, isFetchingNextPage, isError, fetchNextPage]);
}

/** @param {number} first the first row of the page the address names @param {boolean} waiting its rows are still being
 * fetched @returns {number | null} the first row to draw: while waiting, that of the page last drawn, so a list keeps
 * its rows and height until the next ones arrive; null when no page has been drawn yet */
function useHeldFirst(first, waiting) {
  const [held, setHeld] = useState(waiting ? null : first);
  if (!waiting && held !== first) setHeld(first);
  return waiting ? held : first;
}

/** @param {BatchedList} list
 * @param {{ first: number, size: number, short: boolean, every: boolean, setPage: (page: number) => void }} page
 * first is the first row of the page the address names, short that the rows fetched so far don't reach its end, and
 * every that all rows are wanted
 * @returns the rows to draw and where the pager leads. A page whose batch fails keeps the rows of the page last drawn:
 * failed says so, Next asks for the same page again and Previous goes back to the rows on screen */
export function useBatchedPage(list, { first, size, short, every, setPage }) {
  useFetchWhileShort(list, every || short, first);
  const waiting = list.isPending || (short && Boolean(list.hasNextPage));
  const drawnFirst = useHeldFirst(first, waiting);
  const failed = waiting && list.isFetchNextPageError && !list.isFetchingNextPage;
  const asked = first / size;
  const back = failed && drawnFirst !== null && drawnFirst < first ? drawnFirst / size : asked - 1;
  return {
    failed,
    fetching: waiting && (!list.isError || list.isFetchingNextPage),
    drawn: drawnFirst !== null,
    rowsFrom: drawnFirst ?? first,
    next: () => (failed ? list.fetchNextPage() : setPage(asked + 1)),
    previous: () => setPage(back)
  };
}

/** @template {{ key: string, dir: "asc" | "desc" } | null} S
 * @param {S} fallback the order a list opens in, or null for its own order
 * @param {readonly string[]} keys the columns it can sort by @param {{ resets?: string[] }} [options]
 * @returns {[S, (next: (current: S) => NonNullable<S>) => void]} the sort, kept as ?sort=column-dir so it survives
 *   opening a row and coming Back; changing it goes back to the first page */
export function useUrlSort(fallback, keys, { resets = ["page"] } = {}) {
  const values = useMemo(() => keys.flatMap((key) => [`${key}-asc`, `${key}-desc`]), [keys]);
  const [raw, setRaw] = useUrlState("sort", encodeSort(fallback), { resets, values });
  const sort = useMemo(() => decodeSort(raw), [raw]);
  const setSort = (next) => setRaw((current) => encodeSort(next(/** @type {S} */ (decodeSort(current)))));
  return [/** @type {S} */ (sort), setSort];
}

/** @param {string} value such as "score-asc" @returns {{ key: string, dir: "asc" | "desc" } | null} */
function decodeSort(value) {
  if (!value) return null;
  const cut = value.lastIndexOf("-");
  return { key: value.slice(0, cut), dir: value.slice(cut + 1) === "asc" ? "asc" : "desc" };
}

/** @param {{ key: string, dir: string } | null} sort @returns {string} */
function encodeSort(sort) {
  return sort ? `${sort.key}-${sort.dir}` : "";
}
