import { Fragment } from "react";
import { hostParts } from "../../lib/new-look.js";

/** @param {{ host: string }} props */
export function HostName({ host }) {
  return (
    <span className="nl-host">
      {hostParts(host).map((part, index) => (
        <Fragment key={index}>
          {index > 0 && <wbr />}
          {part}
        </Fragment>
      ))}
    </span>
  );
}
