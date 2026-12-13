# Store image assets

Built from the brand files in `public/brand/` by `npm run store:assets` (`scripts/store-assets.mjs`). Edit the script,
not the PNGs, and run it again. It needs the Inter font installed (or `STORE_ASSETS_FONT_DIR` pointing at a folder with
`Inter-SemiBold.otf` or `InterVariable.ttf`) and uses only that font, so the banner text never falls back to another
typeface. `test/store-assets.test.mjs` checks every file below: exact pixel size, colour type and file size.

Product screenshots are not here; they are captured separately.

| File                                             | Size        | Store                     | Field                                                        | File-size limit                     |
| ------------------------------------------------ | ----------- | ------------------------- | ------------------------------------------------------------ | ----------------------------------- |
| `store-assets/shopify/app-icon-1200.png`         | 1200 x 1200 | Shopify App Store         | Partner Dashboard > App listing > App icon                   | no published limit; 1 MB own budget |
| `store-assets/wordpress/icon-128x128.png`        | 128 x 128   | WordPress.org             | SVN assets/ icon                                             | 1 MB (WordPress.org icon limit)     |
| `store-assets/wordpress/icon-256x256.png`        | 256 x 256   | WordPress.org             | SVN assets/ icon, high-DPI                                   | 1 MB (WordPress.org icon limit)     |
| `store-assets/wordpress/banner-772x250.png`      | 772 x 250   | WordPress.org             | SVN assets/ banner                                           | 4 MB (WordPress.org banner limit)   |
| `store-assets/wordpress/banner-1544x500.png`     | 1544 x 500  | WordPress.org             | SVN assets/ banner, high-DPI                                 | 4 MB (WordPress.org banner limit)   |
| `store-assets/chrome/promo-small-440x280.png`    | 440 x 280   | Chrome Web Store          | Store listing > Graphic assets > Small promo tile            | no published limit; 1 MB own budget |
| `store-assets/chrome/promo-marquee-1400x560.png` | 1400 x 560  | Chrome Web Store          | Store listing > Graphic assets > Marquee promo tile          | no published limit; 1 MB own budget |
| `extension/icons/icon-128.png`                   | 128 x 128   | Chrome Web Store          | Store icon (manifest icons.128, packed in the extension zip) | no published limit; 1 MB own budget |
| `store-assets/directories/logo-512.png`          | 512 x 512   | AI and MCP directories    | Logo (PNG)                                                   | no published limit; 1 MB own budget |
| `store-assets/directories/logo.svg`              | vector      | AI and MCP directories    | Logo (SVG), a copy of `public/brand/app-icon.svg`            | none                                |
| `public/og-image.png` (already on the site)      | 1200 x 630  | Directories, launch posts | Social or preview image, where a form asks for one           | none                                |

## What each store asks for

- **Shopify**: 1200 x 1200, JPEG or PNG, "a square image with padding", corners rounded by Shopify, no text, no pricing
  ([best practices](https://shopify.dev/docs/apps/launch/shopify-app-store/best-practices),
  [requirements 4.2.2 and 4.4.3](https://shopify.dev/docs/apps/launch/shopify-app-store/app-store-requirements)). The
  icon is therefore a full square of the brand green with the mark inside its own padding, no wordmark.
- **WordPress.org**: files go in the top-level SVN `assets/` folder (beside `trunk`, not inside it) with exactly these
  names; icons at most 1 MB, banners at most 4 MB; the 1544 x 500 banner only works alongside the 772 x 250 one
  ([plugin assets](https://developer.wordpress.org/plugins/wordpress-org/plugin-assets/)). The banner carries the site
  tagline "The SEO audit that checks its own work." and nothing else.
- **Chrome Web Store**: the store icon is 96 x 96 artwork with 16 px of transparent padding on every side in a 128 x 128
  PNG; promo tiles should avoid text, fill the whole area, have well-defined edges and work at half size
  ([supplying images](https://developer.chrome.com/docs/webstore/images)). So the tiles carry only the logo, on the
  site's dark background, which stands out from the store's light grey. All promo tiles are RGB PNGs with no alpha.
- **AI and MCP directories**: a 512 px PNG logo plus an SVG (`docs/ai-directories.md`). The site already serves the same
  icon at `https://seofixkit.com/brand/app-icon-512.png`; these copies are for forms that want an upload.
