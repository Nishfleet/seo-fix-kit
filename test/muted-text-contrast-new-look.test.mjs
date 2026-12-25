import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../src/design/new-look.css", import.meta.url), "utf8");

/** @param {string} selectorStart */
function tokenBlock(selectorStart) {
  const at = css.indexOf(selectorStart);
  assert.ok(at >= 0, `token block ${selectorStart} exists`);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  /** @type {Record<string, string>} */
  const tokens = {};
  for (const match of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) tokens[match[1]] = match[2].trim();
  return tokens;
}

/** @param {string} hex */
function rgbOf(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

/** @param {string} value @param {Record<string, string>} tokens @param {number[]} under @returns {number[] | null} */
function colourOf(value, tokens, under) {
  const ref = value.match(/^var\((--[\w-]+)\)$/);
  if (ref) return tokens[ref[1]] ? colourOf(tokens[ref[1]], tokens, under) : null;
  if (/^#[0-9a-f]{6}$/i.test(value)) return rgbOf(value);
  const rgba = value.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/);
  if (rgba) {
    const alpha = Number(rgba[4]);
    return [1, 2, 3].map((i, n) => Number(rgba[i]) * alpha + under[n] * (1 - alpha));
  }
  return null;
}

/** @param {number[]} rgb */
function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** @param {number[]} a @param {number[]} b */
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const SURFACES = [
  "--bg",
  "--card-bg",
  "--surface-card",
  "--surface-well",
  "--surface-hover",
  "--surface-strong",
  "--surface-field",
  "--accent-soft",
  "--row-open",
  "--bad-soft"
];

for (const [look, start] of [
  ["light", ':root[data-look="new"] .app-shell,'],
  ["dark", ':root[data-look="new"]:not([data-theme="light"]) .app-shell,']
]) {
  test(`in the ${look} new look, muted text reads at AA on every app surface`, () => {
    const tokens =
      look === "dark"
        ? { ...tokenBlock(':root[data-look="new"] .app-shell,'), ...tokenBlock(start) }
        : tokenBlock(start);
    const card = colourOf(tokens["--card-bg"], tokens, [255, 255, 255]);
    assert.ok(card);
    const ink = colourOf(tokens["--ink-3"], tokens, card);
    assert.ok(ink);
    const low = SURFACES.flatMap((name) => {
      const surface = colourOf(tokens[name] ?? "", tokens, card);
      if (!surface) return [];
      const ratio = contrast(ink, surface);
      return ratio < 4.5 ? [`${name} ${ratio.toFixed(2)}`] : [];
    });
    assert.deepEqual(low, []);
  });
}

const TONE_SURFACES = {
  "--tone-empty": ["--bg", "--card-bg", "--surface-card", "--surface-well"],
  "--tone-good": ["--bg", "--card-bg", "--surface-card", "--surface-well", "--accent-soft"],
  "--tone-warning": ["--bg", "--card-bg", "--surface-card", "--surface-well"],
  "--tone-bad": ["--bg", "--card-bg", "--surface-card", "--surface-well", "--bad-soft"]
};

for (const [look, start] of [
  ["light", ':root[data-look="new"] .app-shell,'],
  ["dark", ':root[data-look="new"]:not([data-theme="light"]) .app-shell,']
]) {
  test(`in the ${look} new look, empty, good, warning and bad tones read at AA on the surfaces they sit on`, () => {
    const tokens =
      look === "dark"
        ? { ...tokenBlock(':root[data-look="new"] .app-shell,'), ...tokenBlock(start) }
        : tokenBlock(start);
    const card = colourOf(tokens["--card-bg"], tokens, [255, 255, 255]);
    assert.ok(card);
    const low = Object.entries(TONE_SURFACES).flatMap(([tone, surfaces]) => {
      const ink = colourOf(tokens[tone] ?? "", tokens, card);
      if (!ink) return [`${tone} missing`];
      return surfaces.flatMap((name) => {
        const surface = colourOf(tokens[name] ?? "", tokens, card);
        if (!surface) return [];
        const ratio = contrast(ink, surface);
        return ratio < 4.5 ? [`${tone} on ${name} ${ratio.toFixed(2)}`] : [];
      });
    });
    assert.deepEqual(low, []);
  });
}
