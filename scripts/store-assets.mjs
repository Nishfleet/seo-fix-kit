import { copyFile, mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SITE_TAGLINE } from "../shared/site-nav.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BRAND = path.join(ROOT, "public", "brand");

export const TAGLINE_LINES = SITE_TAGLINE.split(/ (?=checks )/);

const COLOR = {
  bg: "#070908",
  ink: "#fbf8ef",
  accent: "#98f0cc",
  accentStrong: "#0f7a56",
  gold: "#d6b15f"
};

const MB = 1024 * 1024;
const WORDPRESS_ASSETS = "https://developer.wordpress.org/plugins/wordpress-org/plugin-assets/";
const CHROME_IMAGES = "https://developer.chrome.com/docs/webstore/images";
const SHOPIFY_BEST_PRACTICES = "https://shopify.dev/docs/apps/launch/shopify-app-store/best-practices";
const OWN_BUDGET = { maxBytes: 1 * MB, limit: "no published limit; 1 MB own budget" };

export const STORE_ASSETS = [
  {
    file: "store-assets/shopify/app-icon-1200.png",
    width: 1200,
    height: 1200,
    alpha: false,
    store: "Shopify App Store",
    field: "Partner Dashboard > App listing > App icon",
    source: SHOPIFY_BEST_PRACTICES,
    ...OWN_BUDGET
  },
  {
    file: "store-assets/wordpress/icon-128x128.png",
    width: 128,
    height: 128,
    alpha: false,
    store: "WordPress.org",
    field: "SVN assets/ icon",
    source: WORDPRESS_ASSETS,
    maxBytes: 1 * MB,
    limit: "1 MB (WordPress.org icon limit)"
  },
  {
    file: "store-assets/wordpress/icon-256x256.png",
    width: 256,
    height: 256,
    alpha: false,
    store: "WordPress.org",
    field: "SVN assets/ icon, high-DPI",
    source: WORDPRESS_ASSETS,
    maxBytes: 1 * MB,
    limit: "1 MB (WordPress.org icon limit)"
  },
  {
    file: "store-assets/wordpress/banner-772x250.png",
    width: 772,
    height: 250,
    alpha: false,
    store: "WordPress.org",
    field: "SVN assets/ banner",
    source: WORDPRESS_ASSETS,
    maxBytes: 4 * MB,
    limit: "4 MB (WordPress.org banner limit)"
  },
  {
    file: "store-assets/wordpress/banner-1544x500.png",
    width: 1544,
    height: 500,
    alpha: false,
    store: "WordPress.org",
    field: "SVN assets/ banner, high-DPI",
    source: WORDPRESS_ASSETS,
    maxBytes: 4 * MB,
    limit: "4 MB (WordPress.org banner limit)"
  },
  {
    file: "store-assets/chrome/promo-small-440x280.png",
    width: 440,
    height: 280,
    alpha: false,
    store: "Chrome Web Store",
    field: "Store listing > Graphic assets > Small promo tile",
    source: CHROME_IMAGES,
    ...OWN_BUDGET
  },
  {
    file: "store-assets/chrome/promo-marquee-1400x560.png",
    width: 1400,
    height: 560,
    alpha: false,
    store: "Chrome Web Store",
    field: "Store listing > Graphic assets > Marquee promo tile",
    source: CHROME_IMAGES,
    ...OWN_BUDGET
  },
  {
    file: "extension/icons/icon-128.png",
    width: 128,
    height: 128,
    alpha: true,
    padding: 16,
    store: "Chrome Web Store",
    field: "Store icon (manifest icons.128, packed in the extension zip)",
    source: CHROME_IMAGES,
    ...OWN_BUDGET
  },
  {
    file: "store-assets/directories/logo-512.png",
    width: 512,
    height: 512,
    alpha: true,
    store: "AI and MCP directories",
    field: "Logo (PNG)",
    source: "docs/ai-directories.md",
    ...OWN_BUDGET
  }
];

export const STORE_COPIES = [
  {
    file: "store-assets/directories/logo.svg",
    from: "public/brand/app-icon.svg",
    store: "AI and MCP directories",
    field: "Logo (SVG)"
  }
];

const brandInner = async (name) => {
  const svg = await readFile(path.join(BRAND, name), "utf8");
  const open = svg.indexOf(">", svg.indexOf("<svg")) + 1;
  const close = svg.lastIndexOf("</svg>");
  const viewBox = /viewBox="([^"]+)"/.exec(svg)?.[1];
  if (!viewBox || open <= 0 || close < open) throw new Error(`Cannot read ${name}`);
  const inner = svg
    .slice(open, close)
    .replace(/<title>[^<]*<\/title>/g, "")
    .trim();
  const [, , w, h] = viewBox.split(/\s+/).map(Number);
  return { inner, viewBox, width: w, height: h };
};

const place = (art, { x, y, height, opacity = 1 }) => {
  const width = (art.width / art.height) * height;
  return `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="${art.viewBox}" opacity="${opacity}">${art.inner}</svg>`;
};

const doc = (width, height, viewWidth, viewHeight, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${viewWidth} ${viewHeight}">${body}</svg>`;

const squareIconCells = (size) => {
  const unit = size / 64;
  const on = [
    [42, 10],
    [10, 26],
    [42, 26],
    [26, 42]
  ];
  const off = [
    [10, 10],
    [26, 10],
    [26, 26],
    [10, 42],
    [42, 42]
  ];
  const cell = ([x, y], fillOpacity) =>
    `<rect x="${x * unit}" y="${y * unit}" width="${12 * unit}" height="${12 * unit}" rx="${3.5 * unit}" fill="#fff"${fillOpacity < 1 ? ` fill-opacity="${fillOpacity}"` : ""}/>`;
  return [...off.map((c) => cell(c, 0.22)), ...on.map((c) => cell(c, 1))].join("");
};

const squareIcon = (size) =>
  doc(
    size,
    size,
    size,
    size,
    `<rect width="${size}" height="${size}" fill="${COLOR.accentStrong}"/>${squareIconCells(size)}`
  );

const atmosphere = (w, h, { glowX = 0.78, glowY = 0, grid = 24 } = {}) => `
  <defs>
    <radialGradient id="glow" cx="${glowX}" cy="${glowY}" r="0.85" gradientTransform="translate(${glowX} ${glowY}) scale(${h / w} 1) translate(${-glowX} ${-glowY})">
      <stop offset="0" stop-color="${COLOR.accent}" stop-opacity="0.24"/>
      <stop offset="1" stop-color="${COLOR.accent}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="gold" cx="0.08" cy="1" r="0.6" gradientTransform="translate(0.08 1) scale(${h / w} 1) translate(-0.08 -1)">
      <stop offset="0" stop-color="${COLOR.gold}" stop-opacity="0.1"/>
      <stop offset="1" stop-color="${COLOR.gold}" stop-opacity="0"/>
    </radialGradient>
    <pattern id="grid" width="${grid}" height="${grid}" patternUnits="userSpaceOnUse">
      <path d="M${grid} 0H0V${grid}" fill="none" stroke="${COLOR.ink}" stroke-opacity="0.05" stroke-width="${grid / 48}"/>
    </pattern>
    <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity="0.9"/>
      <stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
    <mask id="gridMask"><rect width="${w}" height="${h}" fill="url(#fade)"/></mask>
    <linearGradient id="headline" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${COLOR.ink}"/>
      <stop offset="1" stop-color="${COLOR.accent}"/>
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="${COLOR.bg}"/>
  <rect width="${w}" height="${h}" fill="url(#grid)" mask="url(#gridMask)"/>
  <rect width="${w}" height="${h}" fill="url(#glow)"/>
  <rect width="${w}" height="${h}" fill="url(#gold)"/>`;

const wordpressBanner = async (scale) => {
  const [logo, mark] = await Promise.all([brandInner("logo-dark.svg"), brandInner("mark-dark.svg")]);
  const w = 772;
  const h = 250;
  const body = `${atmosphere(w, h, { glowX: 0.82 })}
    ${place(mark, { x: 568, y: 41, height: 168, opacity: 0.55 })}
    ${place(logo, { x: 48, y: 44, height: 34 })}
    <text font-family="Inter" font-size="38" font-weight="600" letter-spacing="-1.3" fill="url(#headline)">
      <tspan x="46" y="146">${TAGLINE_LINES[0]}</tspan>
      <tspan x="46" y="192">${TAGLINE_LINES[1]}</tspan>
    </text>`;
  return doc(w * scale, h * scale, w, h, body);
};

const chromeSmall = async () => {
  const logo = await brandInner("logo-dark.svg");
  const w = 440;
  const h = 280;
  const height = 72;
  const width = (logo.width / logo.height) * height;
  const body = `${atmosphere(w, h, { glowX: 0.5, grid: 20 })}
    ${place(logo, { x: (w - width) / 2, y: (h - height) / 2, height })}`;
  return doc(w, h, w, h, body);
};

const chromeMarquee = async () => {
  const [logo, mark] = await Promise.all([brandInner("logo-dark.svg"), brandInner("mark-dark.svg")]);
  const w = 1400;
  const h = 560;
  const height = 96;
  const body = `${atmosphere(w, h, { glowX: 0.76, grid: 40 })}
    ${place(mark, { x: 916, y: 124, height: 312, opacity: 0.55 })}
    ${place(logo, { x: 112, y: (h - height) / 2, height })}`;
  return doc(w, h, w, h, body);
};

const roundedIcon = async (size, artwork) => {
  const icon = await brandInner("app-icon.svg");
  const offset = (size - artwork) / 2;
  return doc(size, size, size, size, place(icon, { x: offset, y: offset, height: artwork }));
};

const BUILDERS = {
  "store-assets/shopify/app-icon-1200.png": () => squareIcon(1200),
  "store-assets/wordpress/icon-128x128.png": () => squareIcon(128),
  "store-assets/wordpress/icon-256x256.png": () => squareIcon(256),
  "store-assets/wordpress/banner-772x250.png": () => wordpressBanner(1),
  "store-assets/wordpress/banner-1544x500.png": () => wordpressBanner(2),
  "store-assets/chrome/promo-small-440x280.png": () => chromeSmall(),
  "store-assets/chrome/promo-marquee-1400x560.png": () => chromeMarquee(),
  "extension/icons/icon-128.png": () => roundedIcon(128, 96),
  "store-assets/directories/logo-512.png": () => roundedIcon(512, 512)
};

const FONT_DIRS = [
  process.env.STORE_ASSETS_FONT_DIR,
  "/usr/share/fonts",
  "/usr/local/share/fonts",
  path.join(os.homedir(), ".local/share/fonts"),
  path.join(os.homedir(), ".fonts"),
  path.join(os.homedir(), "Library/Fonts"),
  "/Library/Fonts"
].filter(Boolean);

const INTER_FILE = /^Inter(-SemiBold\.(otf|ttf)|Variable\.ttf|\[opsz,wght\]\.ttf)$/;

const findInterDir = async () => {
  for (const dir of FONT_DIRS) {
    const entries = await readdir(dir, { recursive: true }).catch(() => []);
    const hit = entries.find((entry) => INTER_FILE.test(path.basename(entry)));
    if (hit) return path.dirname(path.join(dir, hit));
  }
  throw new Error(
    `The Inter font (OFL, https://rsms.me/inter/) was not found in ${FONT_DIRS.join(", ")}. Install it, or set STORE_ASSETS_FONT_DIR to a folder holding Inter-SemiBold.otf or InterVariable.ttf, then run this again.`
  );
};

const useOnlyInter = async () => {
  const fontDir = await findInterDir();
  const configDir = await mkdtemp(path.join(os.tmpdir(), "store-assets-fonts-"));
  const config = path.join(configDir, "fonts.conf");
  await writeFile(
    config,
    `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig><dir>${fontDir}</dir><cachedir>${path.join(configDir, "cache")}</cachedir></fontconfig>\n`
  );
  process.env.FONTCONFIG_FILE = config;
  return fontDir;
};

export const buildStoreAssets = async () => {
  const fontDir = await useOnlyInter();
  console.log(`Inter from ${fontDir}`);
  const { default: sharp } = await import("sharp");
  for (const asset of STORE_ASSETS) {
    const svg = await BUILDERS[asset.file]();
    const out = path.join(ROOT, asset.file);
    await mkdir(path.dirname(out), { recursive: true });
    let image = sharp(Buffer.from(svg));
    image = asset.alpha ? image.ensureAlpha() : image.flatten({ background: COLOR.bg }).removeAlpha();
    const png = await image.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
    const meta = await sharp(png).metadata();
    if (meta.width !== asset.width || meta.height !== asset.height) {
      throw new Error(`${asset.file} is ${meta.width}x${meta.height}, expected ${asset.width}x${asset.height}`);
    }
    if (png.length > asset.maxBytes) throw new Error(`${asset.file} is ${png.length} bytes, over ${asset.limit}`);
    await writeFile(out, png);
    console.log(`${asset.file} ${asset.width}x${asset.height} ${(png.length / 1024).toFixed(1)} KB`);
  }
  for (const copy of STORE_COPIES) {
    const out = path.join(ROOT, copy.file);
    await mkdir(path.dirname(out), { recursive: true });
    await copyFile(path.join(ROOT, copy.from), out);
    console.log(`${copy.file} copied from ${copy.from}`);
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildStoreAssets();
}
