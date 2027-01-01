/* global NodeFilter, requestAnimationFrame */
import { expect } from "../fixtures.mjs";

/**
 * @description Reads the screen the way a person would see it and names what is broken on it: words drawn over other words, words or
 * controls cut off, short names ellipsised in a table, drawings over words, table headings stacked in a list, boxes
 * that scroll sideways, words broken apart and button labels on two lines. With a modal dialog open only the dialog is
 * read.
 * @param {import("@playwright/test").Page} page
 * @returns {Promise<string[]>}
 */
export function layoutFaults(page) {
  return page.evaluate(() => {
    const dialogs = [...document.querySelectorAll("dialog:modal")];
    const scope = dialogs.at(-1) || document.body;
    const page = document.documentElement;
    const faults = new Set();
    const styles = new Map();
    const styleOf = (element) => {
      if (!styles.has(element)) styles.set(element, getComputedStyle(element));
      return styles.get(element);
    };
    const chain = (element) => {
      const nodes = [];
      for (let node = element; node && node !== document.body && node !== page; node = node.parentElement)
        nodes.push(node);
      return nodes;
    };
    const hidden = (element) =>
      styleOf(element).visibility !== "visible" ||
      chain(element).some((node) => {
        const style = styleOf(node);
        const box = node.getBoundingClientRect();
        return (
          style.display === "none" ||
          style.opacity === "0" ||
          style.clipPath !== "none" ||
          (style.position === "absolute" && box.width <= 1) ||
          (node.tagName === "DETAILS" && !node.open && !element.closest("summary"))
        );
      });
    const scrollsSideways = (element) => ["auto", "scroll"].includes(styleOf(element).overflowX);
    const clipsSideways = (element) => ["hidden", "clip"].includes(styleOf(element).overflowX);
    const layerOf = (element) =>
      chain(element).find((node) => ["fixed", "sticky"].includes(styleOf(node).position)) || scope;
    const name = (element) => {
      const words = (element.innerText || element.getAttribute("aria-label") || element.value || "").trim();
      return `"${words.replace(/\s+/g, " ").slice(0, 40)}" <${element.tagName.toLowerCase()} ${String(element.getAttribute("class") || element.parentElement?.getAttribute("class") || "").slice(0, 60)}>`;
    };

    /** @description How far a box reaches past what can show it, ignoring what a sideways scroll can bring into view. */
    const cutBy = (element, box) => {
      for (const node of chain(element)) {
        if (scrollsSideways(node)) return 0;
        if (styleOf(node).textOverflow === "ellipsis") return 0;
        if (node !== element && clipsSideways(node)) {
          const frame = node.getBoundingClientRect();
          const past = Math.max(box.right - frame.right, frame.left - box.left);
          if (past > 1.5) return past;
        }
        if (styleOf(node).position === "fixed") break;
      }
      return Math.max(box.right - page.clientWidth, -box.left);
    };

    const texts = [];
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node.parentElement;
      const words = node.textContent.trim();
      if (!words || element.closest("option, script, style, svg title") || hidden(element)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 1 && rect.height > 1);
      if (!rects.length) continue;
      const lines = new Set(rects.map((rect) => Math.round(rect.top))).size;
      if (words.length >= 4 && lines >= 3 && words.length / lines < 4) faults.add(`letter by letter: ${name(element)}`);
      for (const match of node.textContent.matchAll(/(?<=^|\s)[A-Za-z’']{3,14}(?=$|[\s.,:;!?])/g)) {
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        if (new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1)
          faults.add(`word broken across lines: "${match[0]}" in ${name(element)}`);
      }
      for (const rect of rects) {
        const past = cutBy(element, rect);
        if (past > 1.5) faults.add(`words cut off by ${Math.round(past)}px: ${name(element)}`);
        const shown = { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
        for (const ancestor of chain(element)) {
          const style = styleOf(ancestor);
          if (style.overflowX === "visible" && style.overflowY === "visible") continue;
          const frame = ancestor.getBoundingClientRect();
          shown.left = Math.max(shown.left, frame.left);
          shown.right = Math.min(shown.right, frame.right);
          shown.top = Math.max(shown.top, frame.top);
          shown.bottom = Math.min(shown.bottom, frame.bottom);
        }
        const inset = rect.height * 0.2;
        if (shown.right - shown.left > 1 && shown.bottom - shown.top > inset * 2)
          texts.push({
            node,
            element,
            layer: layerOf(element),
            ...shown,
            top: shown.top + inset,
            bottom: shown.bottom - inset
          });
      }
    }
    texts.sort((a, b) => a.top - b.top);
    for (let i = 0; i < texts.length; i += 1) {
      const a = texts[i];
      for (let j = i + 1; j < texts.length && texts[j].top < a.bottom; j += 1) {
        const b = texts[j];
        if (a.node === b.node || a.layer !== b.layer) continue;
        const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (x > 2 && y > 2) faults.add(`words over words: ${name(a.element)} and ${name(b.element)}`);
      }
    }

    for (const control of scope.querySelectorAll("a[href], button, input, select, textarea, summary")) {
      if (hidden(control)) continue;
      const box = control.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue;
      const past = cutBy(control, box);
      if (past > 1.5) faults.add(`control cut off by ${Math.round(past)}px: ${name(control)}`);
      const button =
        control.matches("button, .app-button, .app-button-secondary, .danger-button") &&
        !control.closest('th[scope="row"]') &&
        control.textContent.trim().length <= 40;
      if (
        !button ||
        [...control.querySelectorAll("*")].some((child) => styleOf(child).display !== "inline" && !child.closest("svg"))
      )
        continue;
      const range = document.createRange();
      range.selectNodeContents(control);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 1 && rect.height > 1);
      if (
        rects.length &&
        Math.max(...rects.map((rect) => rect.top)) - Math.min(...rects.map((rect) => rect.bottom)) > -2
      )
        faults.add(`button label on two lines: ${name(control)}`);
    }

    for (const cell of scope.querySelectorAll('td, [role="cell"]'))
      for (const element of [cell, ...cell.querySelectorAll("*")]) {
        if (styleOf(element).textOverflow !== "ellipsis" || element.scrollWidth - element.clientWidth <= 1) continue;
        if (hidden(element) || element.textContent.trim().length > 30) continue;
        faults.add(`short name cut with an ellipsis: ${name(element)}`);
      }

    for (const drawing of scope.querySelectorAll('[aria-hidden="true"] > svg')) {
      const box = drawing.getBoundingClientRect();
      if (box.width < 60 || box.height < 60 || hidden(drawing)) continue;
      for (const text of texts) {
        if (drawing.contains(text.element) || text.layer !== layerOf(drawing)) continue;
        const x = Math.min(text.right, box.right) - Math.max(text.left, box.left);
        const y = Math.min(text.bottom, box.bottom) - Math.max(text.top, box.top);
        if (x > 2 && y > 2) faults.add(`drawing over words: ${name(text.element)}`);
      }
    }

    for (const row of scope.querySelectorAll('[role="row"]')) {
      const heads = [...row.querySelectorAll('[role="columnheader"]')].filter(
        (head) => head.textContent.trim() && !hidden(head)
      );
      if (heads.length < 3) continue;
      const tops = heads.map((head) => head.getBoundingClientRect());
      if (tops.every((box, index) => !index || box.top >= tops[index - 1].bottom - 1))
        faults.add(`table headings stacked in a list: ${name(row)}`);
    }

    if (page.scrollWidth - page.clientWidth > 1)
      faults.add(`the page scrolls sideways by ${page.scrollWidth - page.clientWidth}px`);
    for (const box of scope.querySelectorAll("*")) {
      if (!scrollsSideways(box) || box.scrollWidth - box.clientWidth <= 1 || hidden(box)) continue;
      if (box.matches('[role="tablist"], [role="radiogroup"], pre, input, textarea, select')) continue;
      faults.add(
        `scrolls sideways by ${box.scrollWidth - box.clientWidth}px: <${box.tagName.toLowerCase()} ${String(box.getAttribute("class") || "")}>`
      );
    }
    return [...faults];
  });
}

export const MID_WIDTHS = [1280, 1180, 1024, 900, 861, 721];

/**
 * @description Checks the screen now showing at every mid width and notes each fault against the screen's name.
 * @param {import("@playwright/test").Page} page
 * @param {string} screen
 * @param {Map<string, number[]>} found
 */
export async function checkMidWidths(page, screen, found) {
  await expect(page.locator('[aria-busy="true"]:visible, .nl-loading-bar:visible'), `${screen} has loaded`).toHaveCount(
    0
  );
  await page.evaluate(() => document.fonts.ready);
  for (const width of MID_WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    let faults = await layoutFaults(page);
    if (faults.length)
      await expect
        .poll(async () => (faults = await layoutFaults(page)).length, { timeout: 1_000 })
        .toBe(0)
        .catch(() => {});
    for (const fault of faults) {
      const key = `${screen}: ${fault}`;
      found.set(key, [...(found.get(key) || []), width]);
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

/** @param {Map<string, number[]>} found */
export const faultList = (found) => [...found].map(([fault, widths]) => `${fault} at ${widths.join(", ")}`);
