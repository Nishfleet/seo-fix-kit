import { Fragment } from "react";
import { hostParts } from "../../lib/new-look.js";

/** @description A label with a hyphen that is short enough for any phone line, so it can be kept whole. */
const SHORT_HYPHENATED = /^(?=.{1,20}$)\S*-\S*$/;

/** @param {{ host: string }} props */
export function HostName({ host }) {
  return (
    <span className="nl-host">
      {hostParts(host).map((part, index) => (
        <Fragment key={index}>
          {index > 0 && <wbr />}
          {SHORT_HYPHENATED.test(part) ? <span className="nl-host-part">{part}</span> : part}
        </Fragment>
      ))}
    </span>
  );
}
