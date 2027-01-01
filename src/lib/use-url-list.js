import { useEffect, useMemo, useState } from "react";
import { useUrlState } from "./use-url-state.js";

/** @param {string} [key] @returns {[number, (index: number) => void]} the zero-based page of a list, kept as a
 *   one-based ?page= so Back from a row returns to the same page; turning a page adds a history entry */
export function useUrlPage(key = "page") {
  const [raw, setRaw] = useUrlState(key, "1", { push: true });
  const index = Math.max(0, Math.floor(Number(raw) || 1) - 1);
  const setIndex = (next) => setRaw(String(Math.max(0, next) + 1));
  return [index, setIndex];
}

/** @param {{ hasNextPage: boolean, isFetchingNextPage: boolean, isError: boolean, fetchNextPage: () => unknown }} list
 * a list fetched in batches @param {boolean} short the rows fetched so far do not cover what is on screen: the page
 * the address names, or every row for a search or a re-sort */
export function useFetchWhileShort({ hasNextPage, isFetchingNextPage, isError, fetchNextPage }, short) {
  useEffect(() => {
    if (short && hasNextPage && !isFetchingNextPage && !isError) fetchNextPage();
  }, [short, hasNextPage, isFetchingNextPage, isError, fetchNextPage]);
}

/** @param {number} first the first row of the page the address names @param {boolean} waiting its rows are still being
 * fetched @returns {number | null} the first row to draw: while waiting, that of the page last drawn, so a list keeps
 * its rows and height until the next ones arrive; null when no page has been drawn yet */
export function useHeldFirst(first, waiting) {
  const [held, setHeld] = useState(waiting ? null : first);
  if (!waiting && held !== first) setHeld(first);
  return waiting ? held : first;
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
