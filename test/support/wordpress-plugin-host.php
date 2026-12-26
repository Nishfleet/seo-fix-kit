<?php
// Runs the real SEO Fix Kit Connector against an in-memory WordPress, one JSON request per stdin line.
// The WordPress functions below keep the behaviour that matters to a round trip: meta is unslashed on save,
// unset meta reads as '', and sanitize_text_field is WordPress's own rules.
define('ABSPATH', '/nowhere/');
define('HOUR_IN_SECONDS', 3600);
$sfk_plugin = getenv('SFK_SEO_PLUGIN');
if ('yoast' === $sfk_plugin) {
	define('WPSEO_VERSION', '24.0');
} elseif ('rankmath' === $sfk_plugin) {
	class RankMath {}
} elseif ('seopress' === $sfk_plugin) {
	define('SEOPRESS_VERSION', '8.0');
} elseif ('tsf' === $sfk_plugin) {
	define('THE_SEO_FRAMEWORK_VERSION', '5.0');
} elseif ('aioseo' === $sfk_plugin) {
	eval('namespace AIOSEO\Plugin\Common\Models; class Post {
		public $post_id = 0;
		public static function getPost($id) {
			$row = new self();
			foreach (isset($GLOBALS["db"]["aioseo"][$id]) ? $GLOBALS["db"]["aioseo"][$id] : array() as $k => $v) { $row->$k = $v; }
			return $row;
		}
		public function exists() { return isset($GLOBALS["db"]["aioseo"][$this->post_id]); }
		public function save() { $GLOBALS["db"]["aioseo"][$this->post_id] = get_object_vars($this); }
	}');
}

$db = array('posts' => array(), 'meta' => array(), 'options' => array(), 'aioseo' => array());

class WP_Error {
	public function __construct(public $code = '', public $message = '', public $data = array()) {}
}
class Sfk_Request implements ArrayAccess {
	public function __construct(private array $params) {}
	public function get_json_params() { return $this->params; }
	public function offsetExists($k): bool { return isset($this->params[$k]); }
	public function offsetGet($k): mixed { return $this->params[$k] ?? null; }
	public function offsetSet($k, $v): void { $this->params[$k] = $v; }
	public function offsetUnset($k): void { unset($this->params[$k]); }
}

function is_wp_error($thing) { return $thing instanceof WP_Error; }
function current_user_can() { return true; }
function absint($n) { return abs((int) $n); }
function home_url($path = '') { return 'https://acme.example' . $path; }
function trailingslashit($v) { return rtrim($v, '/') . '/'; }
function untrailingslashit($v) { return rtrim($v, '/'); }
function wp_parse_url($url, $part = -1) { return parse_url($url, $part); }
function do_action() {}
function clean_post_cache() {}
function wp_cache_delete() {}
function register_rest_route() {}
function get_post_types() { return array('post', 'page'); }
$filters = array();
function add_filter($hook, $callback, $priority = 10) { $GLOBALS['filters'][$hook][$priority][] = $callback; }
function remove_filter($hook, $callback, $priority = 10) {
	$left = array_filter($GLOBALS['filters'][$hook][$priority] ?? array(), fn($each) => $each !== $callback);
	if ($left) {
		$GLOBALS['filters'][$hook][$priority] = $left;
		return;
	}
	unset($GLOBALS['filters'][$hook][$priority]);
	if (empty($GLOBALS['filters'][$hook])) {
		unset($GLOBALS['filters'][$hook]);
	}
}
function apply_filters($hook, $value, ...$args) {
	$priorities = $GLOBALS['filters'][$hook] ?? array();
	ksort($priorities);
	foreach ($priorities as $callbacks) {
		foreach ($callbacks as $callback) {
			$value = $callback($value, ...$args);
		}
	}
	return $value;
}
function delete_transient() {}
function __($text) { return $text; }
function get_edit_post_link($id) { return home_url('/wp-admin/post.php?post=' . $id . '&action=edit'); }
function get_post_type($id) { return $GLOBALS['db']['posts'][$id]['type'] ?? false; }
function get_post($id) { return isset($GLOBALS['db']['posts'][(int) $id]) ? (object) $GLOBALS['db']['posts'][(int) $id] : null; }
function get_the_title($id) { return htmlspecialchars($GLOBALS['db']['posts'][$id]['title'], ENT_QUOTES); }
function get_post_field($field, $id) { return $GLOBALS['db']['posts'][$id][$field] ?? ''; }
function wp_update_post($data) {
	$data = wp_unslash($data);
	$GLOBALS['db']['posts'][$data['ID']]['post_content'] = $data['post_content'];
	return $data['ID'];
}
function url_to_postid($url) {
	foreach ($GLOBALS['db']['posts'] as $id => $post) {
		if (isset($post['url']) && untrailingslashit($post['url']) === untrailingslashit($url)) {
			return $id;
		}
	}
	return 0;
}
function attachment_url_to_postid($url) {
	foreach ($GLOBALS['db']['posts'] as $id => $post) {
		if ('attachment' === $post['type'] && preg_replace('#^https?:#', '', strtolower($post['url'])) === preg_replace('#^https?:#', '', $url)) {
			return $id;
		}
	}
	return 0;
}
function wp_slash($v) { return is_array($v) ? array_map('wp_slash', $v) : (is_string($v) ? addslashes($v) : $v); }
function wp_unslash($v) { return is_array($v) ? array_map('wp_unslash', $v) : (is_string($v) ? stripslashes($v) : $v); }
function get_post_meta($id, $key) { return $GLOBALS['db']['meta'][$id][$key] ?? ''; }
// As WordPress's sanitize_meta: the filters for the post type replace the general ones.
function update_post_meta($id, $key, $value) {
	$general = 'sanitize_post_meta_' . $key;
	$typed = $general . '_for_' . get_post_type($id);
	$GLOBALS['db']['meta'][$id][$key] = apply_filters(isset($GLOBALS['filters'][$typed]) ? $typed : $general, wp_unslash($value), $key);
	return true;
}
function delete_post_meta($id, $key) { unset($GLOBALS['db']['meta'][$id][$key]); return true; }
function get_option($key, $default = false) { return $GLOBALS['db']['options'][$key] ?? $default; }
function update_option($key, $value) { $GLOBALS['db']['options'][$key] = $value; return true; }
function delete_option($key) { unset($GLOBALS['db']['options'][$key]); return true; }
function wp_json_encode($data, $flags = 0) { return json_encode($data, $flags); }
function wp_check_invalid_utf8($text) { return preg_match('//u', (string) $text) ? (string) $text : ''; }
function wp_strip_all_tags($text, $remove_breaks = false) {
	$text = preg_replace('@<(script|style)[^>]*?>.*?</\\1>@si', '', (string) $text);
	$text = strip_tags($text);
	if ($remove_breaks) {
		$text = preg_replace('/[\r\n\t ]+/', ' ', $text);
	}
	return trim($text);
}
function sfk_sanitize($text, $keep_newlines) {
	$filtered = wp_check_invalid_utf8($text);
	if (str_contains($filtered, '<')) {
		$filtered = preg_replace_callback('%<[^>]*?((?=<)|>|$)%', function ($m) {
			return str_contains($m[0], '>') ? $m[0] : htmlspecialchars($m[0]);
		}, $filtered);
		$filtered = str_replace("<\n", "&lt;\n", wp_strip_all_tags($filtered));
	}
	if (!$keep_newlines) {
		$filtered = preg_replace('/[\r\n\t ]+/', ' ', $filtered);
	}
	$filtered = trim($filtered);
	$found = false;
	while (preg_match('/%[a-f0-9]{2}/i', $filtered, $match)) {
		$filtered = str_replace($match[0], '', $filtered);
		$found = true;
	}
	return $found ? trim(preg_replace('/ +/', ' ', $filtered)) : $filtered;
}
function sanitize_text_field($text) { return sfk_sanitize($text, false); }
function sanitize_textarea_field($text) { return sfk_sanitize($text, true); }
function esc_url_raw($url, $protocols = null) {
	if ('' === $url) {
		return '';
	}
	$url = str_replace(' ', '%20', ltrim($url));
	$url = preg_replace('|[^a-z0-9-~+_.?#=!&;,/:%@$\|*\'()\[\]\x80-\xff]|i', '', $url);
	$url = str_replace(array('%0d', '%0a', '%0D', '%0A'), '', $url);
	if (!str_contains($url, ':') && !in_array($url[0] ?? '', array('/', '#', '?'), true)) {
		$url = 'http://' . $url;
	}
	return preg_match('#^([a-z][a-z0-9+.-]*):#i', $url, $m) && !in_array(strtolower($m[1]), array('http', 'https'), true) ? '' : $url;
}
class WP_Http {
	public static function make_absolute_url($url, $base) { return preg_match('#^https?://#i', $url) ? $url : rtrim($base, '/') . '/' . ltrim($url, '/'); }
}
function set_url_scheme($url, $scheme) { return preg_replace('#^https?:#i', $scheme . ':', $url); }

// The parts of WP_HTML_Tag_Processor the plugin uses. Like WordPress, a new attribute goes after the tag name and
// removing one leaves the space around it.
class WP_HTML_Tag_Processor {
	private $at = 0;
	private $start = 0;
	private $tag = '';
	public function __construct(private $html) {}
	public function next_tag($name) {
		$this->commit();
		if (!preg_match('/<' . $name . '\b(?:[^>"\']|"[^"]*"|\'[^\']*\')*>/i', $this->html, $m, PREG_OFFSET_CAPTURE, $this->at)) {
			return false;
		}
		list($this->tag, $this->start) = $m[0];
		$this->at = $this->start + strlen($this->tag);
		return true;
	}
	private function commit() {
		if ('' === $this->tag) {
			return;
		}
		$old = $this->at - $this->start;
		$this->html = substr_replace($this->html, $this->tag, $this->start, $old);
		$this->at = $this->start + strlen($this->tag);
		$this->tag = '';
	}
	private function find($name) {
		$offset = strcspn($this->tag, " \t\r\n/>");
		while (preg_match('/\G[\s\/]*([^\s\/=>]+)(?:\s*=\s*("[^"]*"|\'[^\']*\'|[^\s>]+))?/', $this->tag, $m, PREG_OFFSET_CAPTURE, $offset)) {
			$offset += strlen($m[0][0]);
			if (0 === strcasecmp($m[1][0], $name)) {
				return $m;
			}
		}
		return null;
	}
	public function get_attribute($name) {
		$m = $this->find($name);
		if (!$m) {
			return null;
		}
		return isset($m[2]) ? html_entity_decode(trim($m[2][0], '"\''), ENT_QUOTES | ENT_HTML5, 'UTF-8') : true;
	}
	public function set_attribute($name, $value) {
		$next = $name . '="' . htmlspecialchars($value, ENT_QUOTES) . '"';
		$m = $this->find($name);
		$this->splice($m ? $next : ' ' . $next, $m ? $m[1][1] : strcspn($this->tag, " \t\r\n/>"), $m ? strlen($m[0][0]) - ($m[1][1] - $m[0][1]) : 0);
	}
	public function remove_attribute($name) {
		$m = $this->find($name);
		if ($m) {
			$this->splice('', $m[1][1], strlen($m[0][0]) - ($m[1][1] - $m[0][1]));
		}
	}
	private function splice($text, $from, $length) {
		$before = strlen($this->tag);
		$tag = substr_replace($this->tag, $text, $from, $length);
		$this->html = substr_replace($this->html, $tag, $this->start, $before);
		$this->at = $this->start + strlen($tag);
		$this->tag = $tag;
	}
	public function get_updated_html() {
		return $this->html;
	}
}

function is_admin() { return false; }
function is_404() { return false; }
function wp_doing_ajax() { return false; }
function wp_doing_cron() { return false; }
function wp_safe_redirect($to, $code) { throw new Exception($code . ' ' . $to); }

require getenv('SFK_PLUGIN_FILE');
SEOFixKit_Connector::routes();

// Yoast SEO runs every value of its meta keys through its own sanitize_text_field, which drops "%41" and encodes "<".
// SEOPress and The SEO Framework get the same here, so a write that lets a sanitizer at the value shows.
if (in_array($sfk_plugin, array('yoast', 'seopress', 'tsf'), true)) {
	foreach (SEOFixKit_Connector::meta_keys($sfk_plugin) as $field => $key) {
		if ('jsonLd' === $field) {
			continue;
		}
		foreach (array('', '_for_page') as $suffix) {
			add_filter('sanitize_post_meta_' . $key . $suffix, fn($value) => sanitize_text_field(trim($value)));
		}
	}
}

function sfk_route($method, $route, $query, $body) {
	$c = 'SEOFixKit_Connector';
	$post = 'POST' === $method;
	switch ($route) {
		case 'seofixkit/v1/resolve':
			return $c::resolve(array('url' => $query['url']));
		case 'seofixkit/v1/fields':
			return $post ? $c::write(new Sfk_Request($body)) : $c::read(new Sfk_Request($query));
		case 'seofixkit/v1/redirects':
			return $post ? $c::redirect_save(new Sfk_Request($body)) : $c::redirect_list();
		case 'seofixkit/v1/site-settings':
			return $post ? $c::site_settings_save(new Sfk_Request($body)) : $c::site_settings_get();
		case 'seofixkit/v1/site-schema':
			return $post ? $c::site_schema_save(new Sfk_Request($body)) : $c::site_schema_get();
	}
	if (preg_match('#^wp/v2/types/(\w+)$#', $route)) {
		return array('rest_base' => 'posts', 'rest_namespace' => 'wp/v2');
	}
	if (preg_match('#^wp/v2/posts/(\d+)$#', $route, $m)) {
		if ($post) {
			$type = $GLOBALS['db']['posts'][(int) $m[1]]['type'];
			$prepared = (object) array('ID' => (int) $m[1], 'post_content' => $body['content']);
			$prepared = apply_filters('rest_pre_insert_' . $type, $prepared, new Sfk_Request($body));
			if (is_wp_error($prepared)) {
				return $prepared;
			}
			$GLOBALS['db']['posts'][(int) $m[1]]['post_content'] = $body['content'];
		}
		$raw = $GLOBALS['db']['posts'][(int) $m[1]]['post_content'];
		return array('content' => array('raw' => $raw, 'rendered' => '<div>' . $raw . '</div>'));
	}
	return new WP_Error('rest_no_route', 'No route was found matching the URL and request method.', array('status' => 404));
}

while (false !== ($line = fgets(STDIN))) {
	$in = json_decode($line, true);
	if ('load' === $in['op']) {
		$db = array_replace(array('posts' => array(), 'meta' => array(), 'options' => array(), 'aioseo' => array()), $in['db']);
		$out = array('ok' => true);
	} elseif ('visit' === $in['op']) {
		$_SERVER['REQUEST_URI'] = $in['uri'];
		$out = array('redirect' => null);
		try {
			SEOFixKit_Connector::redirects();
		} catch (Exception $e) {
			$out['redirect'] = $e->getMessage();
		}
	} elseif ('dump' === $in['op']) {
		$out = $db;
	} else {
		$answer = sfk_route($in['method'], $in['route'], $in['query'], $in['body']);
		$out = is_wp_error($answer)
			? array('status' => $answer->data['status'] ?? 500, 'body' => array('code' => $answer->code, 'message' => $answer->message))
			: array('status' => 200, 'body' => $answer);
	}
	echo json_encode($out), "\n";
}
