import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { storageGet, storageSet } from "../../storage.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchTours, markTourSeen } from "../../lib/requests.js";
import { focusInPlace } from "../../lib/focus-in-place.js";
import { isNewLook } from "../../lib/new-look.js";
import { placeCard, TOUR_STEPS, visibleTarget } from "../../lib/coach-marks.js";

const TOUR = "first-report";
const STORAGE_KEY = "sfk-tour-first-report";

/** @param {Element | null} before @param {{ current: HTMLElement | null } | undefined} heading */
function returnFocus(before, heading) {
  if (before instanceof HTMLElement && before !== document.body && before.isConnected && before.getClientRects().length)
    focusInPlace(before);
  else focusInPlace(heading?.current, { reveal: false });
}

/** @param {KeyboardEvent} event @param {HTMLElement} card */
function keepTabInside(event, card) {
  const stops = [...card.querySelectorAll("button:not(:disabled)")];
  if (!stops.length) return;
  const at = stops.indexOf(/** @type {Element} */ (document.activeElement));
  const step = event.shiftKey ? -1 : 1;
  const next = at === -1 ? (event.shiftKey ? stops.length - 1 : 0) : (at + step + stops.length) % stops.length;
  event.preventDefault();
  /** @type {HTMLElement} */ (stops[next]).focus();
}

/** @param {{ heading?: { current: HTMLElement | null } }} props */
export default function FirstReportTour({ heading = undefined }) {
  const queryClient = useQueryClient();
  const seenLocally = storageGet(STORAGE_KEY, "local") === "1";
  const tours = useQuery({
    queryKey: queryKeys.tours,
    queryFn: fetchTours,
    enabled: !seenLocally,
    staleTime: Infinity
  });
  const seen = /** @type {{ seen?: string[] }} */ (tours.data)?.seen || [];
  const ready = !seenLocally && tours.isSuccess && !seen.includes(TOUR);
  const [steps, setSteps] = useState(null);
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState(null);
  const card = useRef(null);
  const next = useRef(null);
  const focusBefore = useRef(/** @type {Element | null} */ (null));
  const titleId = useId();

  useEffect(() => {
    if (!ready) return undefined;
    const timer = window.setTimeout(() => {
      if (document.querySelector("dialog[open]")) return;
      const available = TOUR_STEPS.filter((step) => visibleTarget(step.target));
      if (available.length < 2) return;
      focusBefore.current = document.activeElement;
      setSteps(available);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [ready]);

  const step = steps?.[index];

  const finish = useCallback(
    (outcome) => {
      const active = document.activeElement;
      if (!active || active === document.body || card.current?.contains(active))
        returnFocus(focusBefore.current, heading);
      storageSet(STORAGE_KEY, "1", "local");
      setSteps(null);
      queryClient.setQueryData(queryKeys.tours, { ok: true, seen: [TOUR] });
      markTourSeen(TOUR, outcome).catch(() => {});
    },
    [queryClient, heading]
  );

  const measure = useCallback(() => {
    if (!step || !card.current) return;
    const target = visibleTarget(step.target);
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const size = card.current.getBoundingClientRect();
    setBox({
      spot: { top: rect.top - 6, left: rect.left - 6, width: rect.width + 12, height: rect.height + 12 },
      ...placeCard(rect, size, { width: window.innerWidth, height: window.innerHeight }, step.placement)
    });
  }, [step]);

  useLayoutEffect(() => {
    if (!step) return undefined;
    const target = visibleTarget(step.target);
    target?.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
    const frame = window.requestAnimationFrame(measure);
    const settle = window.setTimeout(measure, 120);
    let height = document.documentElement.scrollHeight;
    const layout = new ResizeObserver(() => {
      const next = document.documentElement.scrollHeight;
      if (next === height) return;
      height = next;
      visibleTarget(step.target)?.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
      measure();
    });
    layout.observe(document.body);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(settle);
      layout.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [step, measure]);

  const focusedStep = useRef(null);
  useEffect(() => {
    if (!step || !box || focusedStep.current === step) return;
    focusedStep.current = step;
    next.current?.focus({ preventScroll: true });
  }, [step, box]);

  useEffect(() => {
    if (!step) return undefined;
    function onKeyDown(event) {
      if (event.key === "Escape") {
        if (isNewLook()) return;
        event.stopPropagation();
        finish("skipped");
        return;
      }
      const inside = card.current?.contains(document.activeElement);
      if (event.key === "Tab" && card.current && (inside || document.activeElement === document.body)) {
        keepTabInside(event, card.current);
        return;
      }
      if (!inside) return;
      if (event.key === "ArrowRight") setIndex((current) => Math.min(current + 1, steps.length - 1));
      else if (event.key === "ArrowLeft") setIndex((current) => Math.max(current - 1, 0));
    }
    function onEscape(event) {
      if (event.key !== "Escape" || event.defaultPrevented || !isNewLook()) return;
      event.preventDefault();
      finish("skipped");
    }
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("keydown", onEscape);
    };
  }, [step, steps, finish]);

  if (!step) return null;
  const last = index === steps.length - 1;

  return createPortal(
    <div className="coach-layer">
      {box && (
        <div
          aria-hidden="true"
          className="coach-spot"
          style={{ top: box.spot.top, left: box.spot.left, width: box.spot.width, height: box.spot.height }}
        />
      )}
      <div
        aria-labelledby={titleId}
        aria-modal="false"
        className={`coach-card ${box?.side || "below"}`}
        ref={card}
        role="dialog"
        style={box ? { top: box.top, left: box.left } : { visibility: "hidden" }}
      >
        <p className="coach-step">
          {index + 1} of {steps.length}
        </p>
        <h2 id={titleId}>{step.title}</h2>
        <p>{step.text}</p>
        <div className="coach-actions">
          <button className="text-button" onClick={() => finish("skipped")} type="button">
            Skip tour
          </button>
          <div>
            {index > 0 && (
              <button className="app-button-secondary" onClick={() => setIndex(index - 1)} type="button">
                Back
              </button>
            )}
            <button
              className="app-button"
              onClick={() => (last ? finish("done") : setIndex(index + 1))}
              ref={next}
              type="button"
            >
              {last ? "Done" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
