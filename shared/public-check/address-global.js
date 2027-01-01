import { unquoteAddressFields } from "../quoted-value.js";
import { publicUrlError } from "./url.js";

Object.assign(globalThis, { sfkAddressError: publicUrlError });
unquoteAddressFields(document);
