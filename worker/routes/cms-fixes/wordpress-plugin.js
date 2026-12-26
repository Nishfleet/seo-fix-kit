import {
  WORDPRESS_PLUGIN_README,
  WORDPRESS_PLUGIN_SLUG,
  WORDPRESS_PLUGIN_VERSION,
  wordpressPluginZip,
  wordpressPluginZipSha256
} from "../../../shared/fix-apply/wordpress-plugin.js";
import { secureHeaders } from "../../lib/http.js";

export async function wordPressPluginUpdateInfo() {
  return new Response(
    JSON.stringify({
      slug: WORDPRESS_PLUGIN_SLUG,
      version: WORDPRESS_PLUGIN_VERSION,
      package: `https://seofixkit.com/downloads/${WORDPRESS_PLUGIN_SLUG}.zip`,
      sha256: await wordpressPluginZipSha256(),
      tested: WORDPRESS_PLUGIN_README.match(/^Tested up to: (.+)$/m)?.[1] || "",
      requires_php: "7.4"
    }),
    {
      headers: secureHeaders({
        "content-type": "application/json; charset=utf-8",
        "cache-control": "public, max-age=3600"
      })
    }
  );
}

export function downloadWordPressPlugin() {
  const folder = WORDPRESS_PLUGIN_SLUG;
  const archive = wordpressPluginZip();
  return new Response(archive, {
    headers: secureHeaders({
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${folder}.zip"`,
      "cache-control": "public, max-age=3600"
    })
  });
}
