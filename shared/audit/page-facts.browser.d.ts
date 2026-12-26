/** @description What the worker-side type check sees of page-facts.browser.js. That file runs in the audited page, so it
 * is checked on its own against the DOM library by tsconfig.browser.json, and the worker check reads these
 * declarations instead. Its results come back from the page as plain JSON, so they are typed loosely here. */

export declare function pageFacts(): Record<string, any>;

export declare function waitForQuietDom(limits: { quietMs: number; maxMs: number }): Promise<boolean>;

export declare function phoneFirstScreenFacts(): {
  width: number;
  fold: number;
  call: string;
  book: string;
  proof: string;
};
