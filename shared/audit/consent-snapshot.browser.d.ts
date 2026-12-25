/** @description What the worker-side type check sees of consent-snapshot.browser.js. That file runs in the audited page, so it is checked on its own against the DOM library by tsconfig.browser.json, and checks its results against these shapes; the worker check reads these declarations instead. */

/** @description A red, green, blue and alpha colour as the snapshot parses it from computed styles. */
export interface Rgb {
  r: number;
  g: number;
  b: number;
  a?: number;
}

/** @description One accept, reject or settings button on the cookie banner, with its size and contrast. */
export interface ConsentButton {
  kind: string;
  text: string;
  width: number;
  height: number;
  fillContrast: number;
  textContrast: number;
  outlined: boolean;
}

/** @description What a CMP's __tcfapi ping or getTCData callback hands back. */
export interface TcfData {
  cmpId?: number;
  cmpLoaded?: boolean;
  tcfPolicyVersion?: number;
  gdprApplies?: boolean | null;
}

/** @description Whether the page has an IAB TCF API, whether it answered, and what it said. */
export interface TcfResult extends TcfData {
  present: boolean;
  responded?: boolean;
}

/** @description The words, wait and patterns snapshotPage takes, passed in because the function runs in the page. */
export interface SnapshotArgs {
  accept: string[];
  reject: string[];
  settings: string[];
  shortExact: string[];
  tcfTimeoutMs: number;
  gpcPattern: string;
  optOutPattern: string;
  adPath: string;
}

/** @description What one look at a page finds: the banner and its buttons, cookie and storage names, the opt-out link, the GPC confirmation text, publisher ad tags and the TCF answer. */
export interface ConsentSnapshot {
  banner: { found: boolean; buttons: ConsentButton[] };
  cookies: string[];
  storage: string[];
  optOutLink: string;
  gpcConfirmation: string;
  adTags: boolean;
  tcf: TcfResult;
  gpcSignal: boolean;
}

export declare function snapshotPage(args: SnapshotArgs): Promise<ConsentSnapshot>;

export declare function clickStoredReject(): boolean;
