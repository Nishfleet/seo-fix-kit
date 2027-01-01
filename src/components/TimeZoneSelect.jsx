import { useMemo } from "react";
import { busyControl } from "../lib/busy-control.js";
import { timeZoneGroups } from "../lib/regional.js";

export function TimeZoneSelect({ id, value, onChange, defaultLabel = "", busy = false }) {
  const groups = useMemo(() => timeZoneGroups([value]), [value]);
  return (
    <select id={id} onChange={(event) => onChange(event.target.value)} value={value} {...busyControl(busy)}>
      {defaultLabel && <option value="">{defaultLabel}</option>}
      <option value="UTC">UTC</option>
      {groups.map((group) => (
        <optgroup key={group.region} label={group.region}>
          {group.zones.map((zone) => (
            <option key={zone.value} value={zone.value}>
              {zone.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
