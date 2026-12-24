import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { WORDPRESS_PLUGIN_PHP } from "../shared/fix-apply/wordpress-plugin.js";

const PERMALINK = "https://acme-widgets.example/about/";
const MARKDOWN_URL = `${PERMALINK}?markdown=1`;

const STUBS = `<?php
define('ABSPATH', '/');
$GLOBALS['sfk_sent'] = array();
function sfk_header($line, $replace = true) { $GLOBALS['sfk_sent'][] = $line; }
register_shutdown_function(function () { echo "\\n--HEADERS--\\n" . json_encode($GLOBALS['sfk_sent']); });
$GLOBALS['sfk'] = json_decode(getenv('SFK_PAGE'), true);
$_SERVER['HTTP_ACCEPT'] = $GLOBALS['sfk']['accept'];
$_SERVER['REQUEST_URI'] = '/about/';
if ($GLOBALS['sfk']['markdownUrl']) { $_GET['markdown'] = '1'; }
function is_admin() { return false; }
function sfk_headers_sent() { return false; }
function is_singular() { return true; }
function is_front_page() { return false; }
function get_queried_object_id() { return 7; }
function get_queried_object() { return get_post(7); }
function get_post($id) { return (object) array('ID' => 7, 'post_content' => '<h2>Team</h2><p>We make <a href="https://acme-widgets.example/widgets">widgets</a>.</p>'); }
function get_post_status($post) { return 'publish'; }
function post_password_required($post) { return $GLOBALS['sfk']['locked']; }
function get_permalink($post) { return '${PERMALINK}'; }
function add_query_arg($key, $value, $url) { return $url . (false === strpos($url, '?') ? '?' : '&') . $key . '=' . $value; }
function get_the_title($post) { return 'About us'; }
function get_option($name, $default = '') { return $default; }
function get_post_meta($id, $key, $single) { return ''; }
function apply_filters($hook, $value) { return $value; }
function wp_strip_all_tags($html) { return strip_tags($html); }
function esc_url_raw($url) { return $url; }
function esc_url($url) { return htmlspecialchars($url); }
function esc_attr($text) { return htmlspecialchars($text); }
function status_header($code) { sfk_header('HTTP ' . $code); }
function home_url($path = '/') { return 'https://acme-widgets.example' . $path; }
function wp_parse_url($url, $part = -1) { return parse_url($url, $part); }
function get_sitemap_url($name) { return 'https://acme-widgets.example/wp-sitemap.xml'; }
function sanitize_text_field($text) { return $text; }
function wp_unslash($text) { return $text; }
function remove_action() {}
?>`;

/** @param {{ accept?: string, markdownUrl?: boolean, locked?: boolean }} page @param {string} call */
function visit(page, call) {
  const plugin = WORDPRESS_PLUGIN_PHP.replace(/\nSEOFixKit_Connector::boot\(\);\s*$/, "\n").replace(
    /(?<![\w$>])(header|headers_sent)\(/g,
    "sfk_$1("
  );
  const result = spawnSync("php", ["-d", "display_errors=stderr"], {
    input: `${STUBS}${plugin}\n${call}`,
    env: {
      ...process.env,
      SFK_PAGE: JSON.stringify({ accept: "text/html", markdownUrl: false, locked: false, ...page })
    },
    encoding: "utf8"
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "", "no PHP warnings");
  const [body, headers] = result.stdout.split("\n--HEADERS--\n");
  return { body, headers: JSON.parse(headers) };
}

const php = spawnSync("php", ["-v"]);
const needsPhp = { skip: php.status !== 0 ? "php is not installed" : false };

test("a post's page never varies on Accept, so a cache can't hand a visitor the Markdown", needsPhp, () => {
  for (const accept of ["text/html", "text/markdown, text/html;q=0.5"]) {
    const page = visit({ accept }, "SEOFixKit_Connector::markdown(); SEOFixKit_Connector::agent_headers();");
    assert.equal(page.body, "", `${accept} gets the normal page, not Markdown`);
    assert.ok(!page.headers.some((line) => /^Vary:/i.test(line)), page.headers.join(" | "));
    assert.ok(!page.headers.some((line) => /text\/markdown; charset/i.test(line)));
    assert.ok(
      page.headers.includes(`Link: <${MARKDOWN_URL}>; rel="alternate"; type="text/markdown"`),
      "agents that ask for Markdown are pointed at its own address"
    );
  }
});

test("the Markdown address serves the post as Markdown with a canonical link back and no index", needsPhp, () => {
  const page = visit({ markdownUrl: true }, "SEOFixKit_Connector::markdown();");
  assert.match(
    page.body,
    /^# About us\n\n## Team\n\nWe make \[widgets\]\(https:\/\/acme-widgets\.example\/widgets\)\.\n$/
  );
  assert.ok(page.headers.includes("Content-Type: text/markdown; charset=utf-8"));
  assert.ok(page.headers.includes(`Link: <${PERMALINK}>; rel="canonical"`));
  assert.ok(page.headers.includes("X-Robots-Tag: noindex"));
  assert.ok(!page.headers.some((line) => /^Vary:/i.test(line)));
});

test("the page's head names its Markdown address", needsPhp, () => {
  const page = visit({}, "SEOFixKit_Connector::head();");
  assert.match(
    page.body,
    /<link rel="alternate" type="text\/markdown" href="https:\/\/acme-widgets\.example\/about\/\?markdown=1" \/>/
  );
});

test("a password-protected post has no Markdown address and its Markdown URL shows the normal page", needsPhp, () => {
  const headers = visit({ locked: true }, "SEOFixKit_Connector::agent_headers();").headers;
  assert.ok(!headers.some((line) => /text\/markdown/.test(line)), headers.join(" | "));
  assert.doesNotMatch(visit({ locked: true }, "SEOFixKit_Connector::head();").body, /text\/markdown/);
  assert.equal(visit({ locked: true, markdownUrl: true }, "SEOFixKit_Connector::markdown();").body, "");
});
