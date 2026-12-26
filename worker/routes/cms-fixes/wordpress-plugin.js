import { WORDPRESS_PLUGIN_SLUG } from "../../../shared/fix-apply/wordpress-plugin.js";
import { WORDPRESS_RELEASE } from "../../../shared/fix-apply/wordpress-release.js";
import { secureHeaders } from "../../lib/http.js";

export async function wordPressPluginUpdateInfo() {
  return new Response(
    JSON.stringify({
      slug: WORDPRESS_PLUGIN_SLUG,
      version: WORDPRESS_RELEASE.version,
      package: `https://seofixkit.com/downloads/${WORDPRESS_PLUGIN_SLUG}.zip`,
      sha256: WORDPRESS_RELEASE.sha256,
      tested: WORDPRESS_RELEASE.tested,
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
  const archive = Uint8Array.from(atob(WORDPRESS_RELEASE.zip), (byte) => byte.charCodeAt(0));
  return new Response(archive, {
    headers: secureHeaders({
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${WORDPRESS_PLUGIN_SLUG}.zip"`,
      "cache-control": "public, max-age=3600"
    })
  });
}
