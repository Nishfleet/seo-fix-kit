import { useState } from "react";
import { useNewLook } from "../../lib/new-look.js";
import { TONES, countBy, crawlMapSections, sectionSummary, squareText } from "../../lib/crawl-map.js";
import { MAP_STATES } from "../../lib/map-states.js";
import { PAGE_MAP_PER_SQUARE, perSquareLabel } from "../../lib/crawl-band.js";

const TONE_RANK = { critical: 0, warning: 1, notice: 2, fixed: 3, clean: 4 };
const HINT = "Point at, tap or tab to a square to see its page.";
const SQUARE = 12;

function SectionSquares({ section, sectionIndex, active, onPick }) {
  const current = active?.section === sectionIndex ? active.index : -1;
  const last = section.pages.length - 1;
  const pickFrom = (event) => {
    const index = Number(event.target?.dataset?.index);
    if (Number.isInteger(index)) onPick({ section: sectionIndex, index });
  };
  const onKeyDown = (event) => {
    const from = Math.max(0, current);
    const columns = Math.max(1, Math.floor((event.currentTarget.clientWidth + 3) / SQUARE));
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
    let next = null;
    if (event.key in steps) next = Math.min(last, Math.max(0, from + steps[event.key]));
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = last;
    if (next === null) return;
    event.preventDefault();
    onPick({ section: sectionIndex, index: next });
  };
  return (
    <span
      aria-activedescendant={current >= 0 ? `crawl-${sectionIndex}-${current}` : undefined}
      aria-label={`${sectionSummary(section)}. Use the arrow keys to move between pages.`}
      className="crawl-map-squares"
      onClick={pickFrom}
      onFocus={() => current < 0 && onPick({ section: sectionIndex, index: 0 })}
      onKeyDown={onKeyDown}
      onPointerMove={pickFrom}
      role="listbox"
      tabIndex={0}
    >
      {section.pages.map((page, index) => (
        <span
          aria-label={squareText(page)}
          aria-selected={index === current}
          className={`crawl-map-square ${page.tone}${index === current ? " active" : ""}`}
          data-index={index}
          id={`crawl-${sectionIndex}-${index}`}
          key={`${page.path}-${index}`}
          role="option"
        />
      ))}
    </span>
  );
}

const pageCount = (count) => `${count.toLocaleString("en-US")} ${count === 1 ? "page" : "pages"}`;

/** @param {{ pages: any[], previous?: any[] | null, onSection?: (label: string | null) => void, selected?: string | null }} props
 */
export function CrawlMap({ pages, previous, onSection, selected = null }) {
  const [active, setActive] = useState(null);
  const newLook = useNewLook();
  const sections = crawlMapSections(pages, previous).map((section) =>
    newLook ? { ...section, pages: [...section.pages].sort((a, b) => TONE_RANK[a.tone] - TONE_RANK[b.tone]) } : section
  );
  if (!sections.length) return null;
  const counts = countBy(sections);
  const tones = (newLook ? MAP_STATES.map((state) => [state.key, state.label]) : TONES).filter(
    ([key]) => key !== "fixed" || counts.fixed > 0
  );
  const picked = active ? sections[active.section]?.pages[active.index] : null;
  return (
    <section className="crawl-map" aria-labelledby="crawl-map-title">
      <div className="crawl-map-head">
        <h2 id="crawl-map-title">Every page, by section</h2>
      </div>
      <ul className="crawl-map-sections">
        {sections.map((section, sectionIndex) => (
          <li key={section.label}>
            {onSection ? (
              <button
                aria-label={`Show only ${section.label}`}
                aria-pressed={selected === section.label}
                className="crawl-map-label crawl-map-filter"
                onClick={() => onSection(selected === section.label ? null : section.label)}
                type="button"
              >
                {section.label.startsWith("/") ? <code>{section.label}</code> : <strong>{section.label}</strong>}
                <span>{pageCount(section.pages.length)}</span>
              </button>
            ) : (
              <span className="crawl-map-label" aria-hidden="true">
                {section.label.startsWith("/") ? <code>{section.label}</code> : <strong>{section.label}</strong>}
                <span>{pageCount(section.pages.length)}</span>
              </span>
            )}
            <SectionSquares active={active} onPick={setActive} section={section} sectionIndex={sectionIndex} />
          </li>
        ))}
      </ul>
      <p aria-live="polite" className={newLook && !picked ? "crawl-map-detail nl-visually-hidden" : "crawl-map-detail"}>
        {picked ? (
          <>
            <code>{picked.path}</code>{" "}
            {picked.detail ||
              (picked.tone === "fixed"
                ? newLook
                  ? "Fixed since the last check"
                  : "Fixed since last audit"
                : "No problems")}
          </>
        ) : newLook ? (
          ""
        ) : (
          HINT
        )}
      </p>
      <ul className="crawl-map-legend" aria-label="Key">
        {newLook && <li className="crawl-map-scale">{perSquareLabel(PAGE_MAP_PER_SQUARE)}</li>}
        {tones.map(([key, label]) => (
          <li key={key}>
            <span className={`crawl-map-square ${key}`} aria-hidden="true" />
            {label} <span className="crawl-map-count">{counts[key].toLocaleString("en-US")}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
