/** @param {{ label: string, field: string, sort: { key: string, dir: string }, onSort: (field: any) => void, className?: string }} props
 * A sortable column head, the same as the Reports list's: the sorted column shows its arrow, the others show it on
 * hover. Styles are rl-sort in reports-new.css.
 */
export function SortHead({ label, field, sort, onSort, className }) {
  const on = sort.key === field;
  return (
    <th aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className={className} scope="col">
      <button className="rl-sort" onClick={() => onSort(field)} type="button">
        {label}
        <span aria-hidden="true" className={on ? "rl-sort-mark rl-sort-on" : "rl-sort-mark"}>
          {on && sort.dir === "asc" ? "↑" : "↓"}
        </span>
      </button>
    </th>
  );
}
