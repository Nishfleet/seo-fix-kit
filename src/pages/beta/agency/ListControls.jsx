import { Icon } from "../../../components/Icon.jsx";
import { PagerButtons } from "../../../components/look/PagerButtons.jsx";
import { PAGE_SIZE } from "./helpers.js";

export function ListSearch({ label, placeholder, value, onChange, ref = undefined, rowRef = undefined }) {
  return (
    <label className="rl-search" ref={rowRef}>
      <Icon name="search" size={16} />
      <span className="nl-visually-hidden">{label}</span>
      <input
        ref={ref}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        type="search"
        value={value}
      />
    </label>
  );
}

export function ListPager({ first, shown, total, noun, onPage, listStart, blockStart = undefined }) {
  if (total <= PAGE_SIZE) return null;
  const count = (value) => value.toLocaleString("en-US");
  return (
    <footer className="rl-foot">
      <span aria-live="polite" className="rl-range">
        {`${count(first + 1)} – ${count(first + shown)} of ${count(total)} ${noun}`}
      </span>
      <PagerButtons
        canNext={first + PAGE_SIZE < total}
        canPrevious={first > 0}
        className="agency-nl-pager"
        drawn={first}
        listStart={listStart}
        blockStart={blockStart}
        onNext={() => onPage(first / PAGE_SIZE + 1)}
        onPrevious={() => onPage(first / PAGE_SIZE - 1)}
      />
    </footer>
  );
}
