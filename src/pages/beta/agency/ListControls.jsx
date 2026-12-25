import { Icon } from "../../../components/Icon.jsx";
import { PAGE_SIZE } from "./helpers.js";

export function ListSearch({ label, placeholder, value, onChange }) {
  return (
    <label className="rl-search">
      <Icon name="search" size={16} />
      <span className="nl-visually-hidden">{label}</span>
      <input onChange={(event) => onChange(event.target.value)} placeholder={placeholder} type="search" value={value} />
    </label>
  );
}

export function ListPager({ first, shown, total, noun, onPage }) {
  if (total <= PAGE_SIZE) return null;
  const count = (value) => value.toLocaleString("en-US");
  return (
    <footer className="rl-foot">
      <span aria-live="polite" className="rl-range">
        {`${count(first + 1)} – ${count(first + shown)} of ${count(total)} ${noun}`}
      </span>
      <span className="agency-nl-pager">
        <button
          className="app-button-secondary"
          disabled={first === 0}
          onClick={() => onPage(first / PAGE_SIZE - 1)}
          type="button"
        >
          Previous
        </button>
        <button
          className="app-button-secondary"
          disabled={first + PAGE_SIZE >= total}
          onClick={() => onPage(first / PAGE_SIZE + 1)}
          type="button"
        >
          Next
        </button>
      </span>
    </footer>
  );
}
