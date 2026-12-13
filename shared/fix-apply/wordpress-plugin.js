import { WORDPRESS_PLUGIN_UNINSTALL_PHP } from "./wordpress-uninstall.js";

export const WORDPRESS_PLUGIN_VERSION = "1.13.0";
export const WORDPRESS_PLUGIN_UPDATE_URL = "https://seofixkit.com/downloads/seo-fix-kit-connector.json";
export const WORDPRESS_PLUGIN_SLUG = "seo-fix-kit-connector";

export const WORDPRESS_PLUGIN_PHP = String.raw`<?php
/**
 * Plugin Name: SEO Fix Kit Connector
 * Plugin URI: https://seofixkit.com/
 * Description: Check your site's SEO score from wp-admin, score posts live against the pages that outrank them in the block editor, and let SEO Fix Kit apply the fixes you approve (titles, meta descriptions, canonical URLs, social share tags and structured data). Writes into Yoast SEO, Rank Math, SEOPress, All in One SEO or The SEO Framework when one is active.
 * Version: ${WORDPRESS_PLUGIN_VERSION}
 * Requires at least: 5.6
 * Requires PHP: 7.4
 * Update URI: https://seofixkit.com/
 * Author: SEO Fix Kit
 * Author URI: https://seofixkit.com/
 * License: GPLv2 or later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain: seo-fix-kit-connector
 */

if (!defined('ABSPATH')) {
	exit;
}

final class SEOFixKit_Connector {
	const NS = 'seofixkit/v1';
	const FIELDS = array('title', 'description', 'canonical', 'og:title', 'og:description', 'og:image', 'jsonLd');
	const SERVICE = 'https://seofixkit.com';
	const PAGE = 'seo-fix-kit';
	const RESULT = 'seofixkit_last_check';
	const KEY_OPTION = 'seofixkit_api_key';
	const VERSION_TAG = '${WORDPRESS_PLUGIN_VERSION}';
	const HAND_EDIT_PLUGINS = array('slimseo', 'squirrly', 'smartcrawl');
	const NOT_FOUND = 'seofixkit_404_log';
	const REDIRECTS = 'seofixkit_redirects';
	const SITE_SCHEMA = 'seofixkit_site_schema';
	const ROBOTS_TXT = 'seofixkit_robots_txt';
	const CRAWL_CLEANUP = 'seofixkit_crawl_cleanup';
	const AUTO_REDIRECTS = 'seofixkit_auto_redirects';
	const INDEXNOW_KEY = 'seofixkit_indexnow_key';
	const CONTENT_SIGNAL = 'seofixkit_content_signal';
	const DASHBOARD = 'seofixkit_dashboard';
	const GA4_ID = 'seofixkit_ga4_id';
	const UPDATE_INFO = 'seofixkit_update_info';
	private static $old_links = array();

	public static function boot() {
		add_action('rest_api_init', array(__CLASS__, 'routes'));
		add_action('admin_menu', array(__CLASS__, 'menu'));
		add_action('wp_dashboard_setup', array(__CLASS__, 'dashboard_setup'));
		add_action('wp_head', array(__CLASS__, 'ga4_tag'), 5);
		add_action('admin_post_seofixkit_check', array(__CLASS__, 'run_check'));
		add_action('enqueue_block_editor_assets', array(__CLASS__, 'editor_assets'));
		add_filter('plugin_action_links_' . plugin_basename(__FILE__), array(__CLASS__, 'action_links'));
		add_filter('update_plugins_seofixkit.com', array(__CLASS__, 'update_check'), 10, 3);
		add_filter('pre_set_site_transient_update_plugins', array(__CLASS__, 'update_transient'));
		add_action('wp_head', array(__CLASS__, 'head'), 1);
		add_action('send_headers', array(__CLASS__, 'agent_headers'));
		add_action('template_redirect', array(__CLASS__, 'markdown'), 0);
		add_action('wp_head', array(__CLASS__, 'site_schema'), 2);
		add_action('template_redirect', array(__CLASS__, 'redirects'), 1);
		add_filter('wp_robots', array(__CLASS__, 'robots_directives'));
		add_filter('robots_txt', array(__CLASS__, 'robots_txt'), 999, 2);
		add_action('template_redirect', array(__CLASS__, 'crawl_cleanup'), 2);
		add_action('init', array(__CLASS__, 'crawl_cleanup_head'));
		add_action('parse_request', array(__CLASS__, 'indexnow_key_file'), 0);
		add_action('pre_post_update', array(__CLASS__, 'remember_link'), 10, 1);
		add_action('post_updated', array(__CLASS__, 'link_changed'), 10, 3);
		add_action('wp_trash_post', array(__CLASS__, 'link_gone'), 10, 1);
		add_action('untrashed_post', array(__CLASS__, 'link_back'), 10, 1);
		add_action('wp_abilities_api_categories_init', array(__CLASS__, 'ability_category'));
		add_action('wp_abilities_api_init', array(__CLASS__, 'abilities'));
		add_filter('pre_get_document_title', array(__CLASS__, 'document_title'), 20);
	}

	public static function seo_plugin() {
		if (defined('WPSEO_VERSION')) {
			return 'yoast';
		}
		if (class_exists('RankMath')) {
			return 'rankmath';
		}
		if (defined('SEOPRESS_VERSION')) {
			return 'seopress';
		}
		if (class_exists('\\AIOSEO\\Plugin\\Common\\Models\\Post')) {
			return 'aioseo';
		}
		if (defined('THE_SEO_FRAMEWORK_VERSION')) {
			return 'tsf';
		}
		if (defined('SLIM_SEO_VER')) {
			return 'slimseo';
		}
		if (defined('SQ_VERSION')) {
			return 'squirrly';
		}
		if (defined('WDS_VERSION')) {
			return 'smartcrawl';
		}
		return '';
	}

	public static function meta_keys($plugin) {
		$maps = array(
			'yoast' => array(
				'title' => '_yoast_wpseo_title',
				'description' => '_yoast_wpseo_metadesc',
				'canonical' => '_yoast_wpseo_canonical',
				'og:title' => '_yoast_wpseo_opengraph-title',
				'og:description' => '_yoast_wpseo_opengraph-description',
				'og:image' => '_yoast_wpseo_opengraph-image',
			),
			'rankmath' => array(
				'title' => 'rank_math_title',
				'description' => 'rank_math_description',
				'canonical' => 'rank_math_canonical_url',
				'og:title' => 'rank_math_facebook_title',
				'og:description' => 'rank_math_facebook_description',
				'og:image' => 'rank_math_facebook_image',
			),
			'seopress' => array(
				'title' => '_seopress_titles_title',
				'description' => '_seopress_titles_desc',
				'canonical' => '_seopress_robots_canonical',
				'og:title' => '_seopress_social_fb_title',
				'og:description' => '_seopress_social_fb_desc',
				'og:image' => '_seopress_social_fb_img',
			),
			'tsf' => array(
				'title' => '_genesis_title',
				'description' => '_genesis_description',
				'canonical' => '_genesis_canonical_uri',
				'og:title' => '_open_graph_title',
				'og:description' => '_open_graph_description',
				'og:image' => '_social_image_url',
			),
		);
		$own = array(
			'title' => '_seofixkit_title',
			'description' => '_seofixkit_description',
			'canonical' => '_seofixkit_canonical',
			'og:title' => '_seofixkit_og_title',
			'og:description' => '_seofixkit_og_description',
			'og:image' => '_seofixkit_og_image',
		);
		$keys = isset($maps[$plugin]) ? $maps[$plugin] : $own;
		$keys['jsonLd'] = '_seofixkit_json_ld';
		return $keys;
	}

	public static function routes() {
		self::site_routes();
		register_rest_route(self::NS, '/resolve', array(
			'methods' => 'GET',
			'callback' => array(__CLASS__, 'resolve'),
			'permission_callback' => function () {
				return current_user_can('edit_posts') || current_user_can('edit_pages');
			},
			'args' => array('url' => array('required' => true, 'type' => 'string')),
		));
		register_rest_route(self::NS, '/fields', array(
			array(
				'methods' => 'GET',
				'callback' => array(__CLASS__, 'read'),
				'permission_callback' => array(__CLASS__, 'can_edit'),
				'args' => array(
					'id' => array('required' => true, 'type' => 'integer'),
					'alts' => array('type' => 'array', 'items' => array('type' => 'string')),
				),
			),
			array(
				'methods' => 'POST',
				'callback' => array(__CLASS__, 'write'),
				'permission_callback' => array(__CLASS__, 'can_edit'),
				'args' => array(
					'id' => array('required' => true, 'type' => 'integer'),
					'fields' => array('required' => true, 'type' => 'object'),
				),
			),
		));
		register_rest_route(self::NS, '/editor/brief', array(
			'methods' => 'POST',
			'callback' => array(__CLASS__, 'editor_brief'),
			'permission_callback' => array(__CLASS__, 'can_write'),
			'args' => array('keyword' => array('required' => true, 'type' => 'string')),
		));
		register_rest_route(self::NS, '/editor/briefs', array(
			'methods' => 'GET',
			'callback' => array(__CLASS__, 'editor_briefs'),
			'permission_callback' => array(__CLASS__, 'can_write'),
		));
		register_rest_route(self::NS, '/editor/open', array(
			'methods' => 'POST',
			'callback' => array(__CLASS__, 'editor_open'),
			'permission_callback' => array(__CLASS__, 'can_write'),
			'args' => array('brief' => array('required' => true, 'type' => 'string')),
		));
		register_rest_route(self::NS, '/editor/key', array(
			'methods' => 'POST',
			'callback' => array(__CLASS__, 'editor_key'),
			'permission_callback' => array(__CLASS__, 'can_write'),
			'args' => array('key' => array('required' => true, 'type' => 'string')),
		));
		register_rest_route(self::NS, '/editor/score', array(
			'methods' => 'POST',
			'callback' => array(__CLASS__, 'editor_score'),
			'permission_callback' => array(__CLASS__, 'can_write'),
			'args' => array('brief' => array('required' => true, 'type' => 'string')),
		));
	}

	public static function api_key() {
		if (defined('SEOFIXKIT_API_KEY') && '' !== (string) SEOFIXKIT_API_KEY) {
			return (string) SEOFIXKIT_API_KEY;
		}
		return (string) get_user_meta(get_current_user_id(), self::KEY_OPTION, true);
	}

	public static function editor_key($request) {
		$key = sanitize_text_field((string) $request['key']);
		if ('' !== $key && !preg_match('/^sfk_[A-Za-z0-9_]+$/', $key)) {
			return new WP_Error('seofixkit_bad_key', __('That does not look like an SEO Fix Kit API key.', 'seo-fix-kit-connector'), array('status' => 400));
		}
		if ('' === $key) {
			delete_user_meta(get_current_user_id(), self::KEY_OPTION);
		} else {
			update_user_meta(get_current_user_id(), self::KEY_OPTION, $key);
		}
		return array('ok' => true, 'hasKey' => '' !== self::api_key());
	}

	public static function can_write() {
		return current_user_can('edit_posts') || current_user_can('edit_pages');
	}

	private static function service($path, $body = null) {
		$key = self::api_key();
		if ('' === $key) {
			return new WP_Error('seofixkit_no_key', __('Add your SEO Fix Kit API key in this sidebar first.', 'seo-fix-kit-connector'), array('status' => 400));
		}
		$headers = array('content-type' => 'application/json', 'authorization' => 'Bearer ' . $key);
		$response = null === $body
			? wp_remote_get(self::SERVICE . $path, array('timeout' => 30, 'headers' => $headers))
			: wp_remote_post(self::SERVICE . $path, array('timeout' => 90, 'headers' => $headers, 'body' => wp_json_encode($body)));
		if (is_wp_error($response)) {
			return new WP_Error('seofixkit_unreachable', $response->get_error_message(), array('status' => 502));
		}
		$data = json_decode(wp_remote_retrieve_body($response), true);
		$code = (int) wp_remote_retrieve_response_code($response);
		if ($code >= 400 || !is_array($data)) {
			$message = is_array($data) && !empty($data['error']) ? (string) $data['error'] : __('SEO Fix Kit could not score this right now.', 'seo-fix-kit-connector');
			return new WP_Error('seofixkit_error', $message, array('status' => $code >= 400 ? $code : 502));
		}
		return $data;
	}

	public static function editor_brief($request) {
		return self::service('/v1/content-briefs', array(
			'keyword' => sanitize_text_field((string) $request['keyword']),
			'site' => wp_parse_url(home_url('/'), PHP_URL_HOST),
		));
	}

	public static function editor_briefs() {
		$data = self::service('/v1/content-briefs?site=' . rawurlencode((string) wp_parse_url(home_url('/'), PHP_URL_HOST)));
		if (is_wp_error($data)) {
			return $data;
		}
		$briefs = array();
		foreach ((array) ($data['briefs'] ?? array()) as $brief) {
			if (!empty($brief['checkedAt'])) {
				$briefs[] = array('id' => (string) $brief['id'], 'keyword' => (string) $brief['keyword'], 'status' => (string) $brief['status']);
			}
		}
		return array('briefs' => $briefs);
	}

	public static function editor_open($request) {
		$brief = preg_replace('/[^a-f0-9]/', '', (string) $request['brief']);
		return self::service('/v1/content-briefs/' . $brief);
	}

	public static function editor_score($request) {
		$brief = preg_replace('/[^a-f0-9]/', '', (string) $request['brief']);
		return self::service('/v1/content-briefs/' . $brief . '/score', array(
			'title' => sanitize_text_field((string) $request['title']),
			'html' => wp_kses_post((string) $request['html']),
		));
	}

	public static function editor_assets() {
		if (!current_user_can('edit_posts')) {
			return;
		}
		wp_register_script('seofixkit-editor', false, array('wp-plugins', 'wp-edit-post', 'wp-element', 'wp-components', 'wp-data', 'wp-api-fetch'), self::VERSION_TAG, true);
		wp_enqueue_script('seofixkit-editor');
		wp_add_inline_script('seofixkit-editor', 'window.seofixkitHasKey = ' . ('' !== self::api_key() ? 'true' : 'false') . ';', 'before');
		wp_add_inline_script('seofixkit-editor', self::editor_script());
	}

	private static function editor_script() {
		return <<<'JS'
(function (wp) {
	var el = wp.element.createElement;
	var useState = wp.element.useState;
	var useEffect = wp.element.useEffect;
	var C = wp.components;
	var Sidebar = (wp.editor && wp.editor.PluginSidebar) || wp.editPost.PluginSidebar;
	function Panel() {
		var s = useState(''), keyword = s[0], setKeyword = s[1];
		var b = useState(null), brief = b[0], setBrief = b[1];
		var r = useState(null), score = r[0], setScore = r[1];
		var e = useState(''), error = e[0], setError = e[1];
		var l = useState(false), busy = l[0], setBusy = l[1];
		var h = useState(!!window.seofixkitHasKey), hasKey = h[0], setHasKey = h[1];
		var k = useState(''), apiKey = k[0], setApiKey = k[1];
		var sv = useState([]), saved = sv[0], setSaved = sv[1];
		var post = wp.data.useSelect(function (select) {
			var ed = select('core/editor');
			return { id: ed.getCurrentPostId(), title: ed.getEditedPostAttribute('title') || '', html: ed.getEditedPostContent() || '' };
		}, []);
		var memory = 'seofixkit-brief-' + post.id;
		function open(id) {
			if (!id) return;
			setBusy(true);
			wp.apiFetch({ path: '/seofixkit/v1/editor/open', method: 'POST', data: { brief: id } })
				.then(function (res) { setBrief(res.brief); setError(''); try { window.localStorage.setItem(memory, id); } catch (ignore) {} })
				.catch(function (err) { setError(err.message || 'That brief could not be opened.'); })
				.then(function () { setBusy(false); });
		}
		useEffect(function () {
			if (!hasKey) return;
			wp.apiFetch({ path: '/seofixkit/v1/editor/briefs' })
				.then(function (res) { setSaved(res.briefs || []); })
				.catch(function () { setSaved([]); });
			var remembered = '';
			try { remembered = window.localStorage.getItem(memory) || ''; } catch (ignore) {}
			if (remembered) open(remembered);
		}, [hasKey]);
		useEffect(function () {
			if (!brief) return undefined;
			var timer = setTimeout(function () {
				wp.apiFetch({ path: '/seofixkit/v1/editor/score', method: 'POST', data: { brief: brief.id, title: post.title, html: post.html } })
					.then(function (res) { setScore(res.score); setError(''); })
					.catch(function (err) { setError(err.message || 'Scoring failed.'); });
			}, 800);
			return function () { clearTimeout(timer); };
		}, [brief, post.title, post.html]);
		function start() {
			setBusy(true);
			wp.apiFetch({ path: '/seofixkit/v1/editor/brief', method: 'POST', data: { keyword: keyword } })
				.then(function (res) { setBrief(res.brief); setError(''); })
				.catch(function (err) { setError(err.message || 'That did not work.'); })
				.then(function () { setBusy(false); });
		}
		function saveKey() {
			wp.apiFetch({ path: '/seofixkit/v1/editor/key', method: 'POST', data: { key: apiKey } })
				.then(function (res) { setHasKey(res.hasKey); setApiKey(''); setError(''); })
				.catch(function (err) { setError(err.message || 'That key was not saved.'); });
		}
		if (!hasKey) {
			return el(Sidebar, { name: 'seofixkit-content-score', title: 'SEO Fix Kit content score', icon: 'chart-bar' }, el(C.PanelBody, null, [
				el('p', { key: 'p' }, 'Paste your API key from Developers in your SEO Fix Kit account. It is saved for your WordPress user only and never sent to the browser again.'),
				el(C.TextControl, { key: 'i', label: 'API key', type: 'password', value: apiKey, onChange: setApiKey }),
				el(C.Button, { key: 's', variant: 'primary', disabled: !apiKey, onClick: saveKey }, 'Save key'),
				error ? el(C.Notice, { key: 'e', status: 'error', isDismissible: false }, error) : null
			]));
		}
		var children = [
			el(C.TextControl, { key: 'k', label: 'Search term', value: keyword, onChange: setKeyword }),
			el(C.Button, { key: 'b', variant: 'secondary', isBusy: busy, disabled: busy || !keyword, onClick: start }, brief ? 'Switch search term' : 'Score this post')
		];
		if (saved.length) {
			children.push(el(C.SelectControl, {
				key: 'sv',
				label: 'Or use a saved brief',
				value: brief && saved.some(function (x) { return x.id === brief.id; }) ? brief.id : '',
				options: [{ label: 'Choose a brief', value: '' }].concat(saved.map(function (x) { return { label: x.keyword + ' (' + x.status + ')', value: x.id }; })),
				onChange: open
			}));
		}
		if (error) children.push(el(C.Notice, { key: 'e', status: 'error', isDismissible: false }, error));
		if (brief && brief.notes) children.push(el('div', { key: 'n', style: { borderLeft: '3px solid #0f7a56', padding: '8px 12px', margin: '12px 0', whiteSpace: 'pre-wrap' } }, brief.notes));
		var target = brief && brief.plan && brief.plan.targetWords;
		if (target) children.push(el('p', { key: 'tw' }, 'Aim for about ' + target + ' words.'));
		var added = [];
		((brief && brief.plan && brief.plan.outline) || []).forEach(function (item) {
			if (!item.yours) return;
			if (item.h2 === 'Questions to answer') added = added.concat(item.h3 || []);
			else added.push(item.h2);
		});
		if (added.length) children.push(el('ul', { key: 'ad' }, added.map(function (h) { return el('li', { key: h }, h + ' (from the brief)'); })));
		if (score && score.status === 'ready') {
			children.push(el('h2', { key: 's', style: { fontSize: '28px', margin: '16px 0 4px' } }, score.score + '/100'));
			children.push(el('p', { key: 'w' }, score.page.wordCount + ' words, typical ' + score.benchmark.wordCount + '. ' + score.missingCount + ' terms missing.'));
			if (score.factCoverage) children.push(el('p', { key: 'f' }, score.factCoverage.covered + ' of ' + score.factCoverage.total + ' key facts covered.'));
			if (score.inclusiveLanguage && score.inclusiveLanguage.length) children.push(el('p', { key: 'i' }, 'Wording to review: ' + score.inclusiveLanguage.slice(0, 5).map(function (w) { return w.phrase + ' (try ' + w.instead + ')'; }).join(', ')));
			var img = score.images;
			if (img && img.images) {
				var notes = [];
				if (img.missing) notes.push(img.missing + ' of ' + img.images + ' images have no alt text.');
				if (img.tooLong.length) notes.push(img.tooLong.length + ' alt texts run past 100 characters.');
				if (img.fileNames.length) notes.push('Alt text that is a file name: ' + img.fileNames.join(', ') + '.');
				if (img.stuffed.length) notes.push('Alt text that stuffs keywords: ' + img.stuffed.join(', ') + '.');
				if (img.duplicates.length) notes.push('The same alt text on more than one image: ' + img.duplicates.join(', ') + '.');
				if (img.keywordInAlt === false) notes.push('No image alt text mentions the search term.');
				children.push(el('p', { key: 'img' }, notes.length ? notes.join(' ') : 'Every image has good alt text.'));
			}
			children.push(el('ol', { key: 'a' }, score.actions.slice(0, 5).map(function (a) { return el('li', { key: a }, a); })));
			children.push(el('ul', { key: 't' }, score.terms.slice(0, 25).map(function (t) {
				return el('li', { key: t.term, style: { opacity: t.status === 'covered' ? 0.6 : 1 } }, t.term + ' (' + t.yours + '/' + t.typical + ')');
			})));
		}
		return el(Sidebar, { name: 'seofixkit-content-score', title: 'SEO Fix Kit content score', icon: 'chart-bar' }, el(C.PanelBody, null, children));
	}
	wp.plugins.registerPlugin('seofixkit-content-score', { render: Panel });
})(window.wp);
JS;
	}

	public static function can_manage() {
		return current_user_can('manage_options');
	}

	private static function site_routes() {
		register_rest_route(self::NS, '/404s', array(
			array('methods' => 'GET', 'callback' => array(__CLASS__, 'not_found_list'), 'permission_callback' => array(__CLASS__, 'can_manage')),
			array('methods' => 'DELETE', 'callback' => array(__CLASS__, 'not_found_clear'), 'permission_callback' => array(__CLASS__, 'can_manage')),
		));
		register_rest_route(self::NS, '/redirects', array(
			array('methods' => 'GET', 'callback' => array(__CLASS__, 'redirect_list'), 'permission_callback' => array(__CLASS__, 'can_manage')),
			array(
				'methods' => 'POST',
				'callback' => array(__CLASS__, 'redirect_save'),
				'permission_callback' => array(__CLASS__, 'can_manage'),
				'args' => array('redirects' => array('required' => true, 'type' => 'array')),
			),
		));
		register_rest_route(self::NS, '/site-settings', array(
			array('methods' => 'GET', 'callback' => array(__CLASS__, 'site_settings_get'), 'permission_callback' => array(__CLASS__, 'can_manage')),
			array(
				'methods' => 'POST',
				'callback' => array(__CLASS__, 'site_settings_save'),
				'permission_callback' => array(__CLASS__, 'can_manage'),
				'args' => array(
					'robotsTxt' => array('type' => array('string', 'null')),
					'crawlCleanup' => array('type' => array('array', 'null'), 'items' => array('type' => 'string')),
					'autoRedirects' => array('type' => 'boolean'),
				),
			),
		));
		register_rest_route(self::NS, '/site-schema', array(
			array('methods' => 'GET', 'callback' => array(__CLASS__, 'site_schema_get'), 'permission_callback' => array(__CLASS__, 'can_manage')),
			array(
				'methods' => 'POST',
				'callback' => array(__CLASS__, 'site_schema_save'),
				'permission_callback' => array(__CLASS__, 'can_manage'),
				'args' => array('jsonLd' => array('required' => true, 'type' => 'string')),
			),
		));
	}

	private static function cleanup_flags() {
		$flags = get_option(self::CRAWL_CLEANUP, array());
		return array_values(array_intersect(array('attachments', 'feeds', 'replytocom'), is_array($flags) ? $flags : array()));
	}

	public static function site_settings_get() {
		return array(
			'robotsTxt' => (string) get_option(self::ROBOTS_TXT, ''),
			'crawlCleanup' => self::cleanup_flags(),
			'autoRedirects' => 'off' !== get_option(self::AUTO_REDIRECTS, 'on'),
			'indexNowKey' => (string) get_option(self::INDEXNOW_KEY, ''),
			'contentSignal' => self::content_signal(),
			'dashboard' => '' !== self::dashboard_setting('url'),
			'ga4Id' => self::ga4_id(),
			'ga4Elsewhere' => self::ga4_elsewhere(),
			'physicalRobots' => file_exists(ABSPATH . 'robots.txt'),
		);
	}

	public static function site_settings_save($request) {
		$params = $request->get_json_params();
		if (is_array($params) && array_key_exists('robotsTxt', $params)) {
			$text = is_string($params['robotsTxt']) ? str_replace(array("\r\n", "\r"), "\n", $params['robotsTxt']) : '';
			$text = substr(wp_strip_all_tags($text), 0, 32000);
			if ('' === trim($text)) {
				delete_option(self::ROBOTS_TXT);
			} else {
				update_option(self::ROBOTS_TXT, $text, false);
			}
		}
		if (is_array($params) && array_key_exists('dashboardUrl', $params)) {
			$url = is_string($params['dashboardUrl']) ? esc_url_raw($params['dashboardUrl']) : '';
			$token = isset($params['dashboardToken']) && is_string($params['dashboardToken']) ? $params['dashboardToken'] : '';
			$connection = isset($params['dashboardConnection']) && is_string($params['dashboardConnection']) ? $params['dashboardConnection'] : '';
			if (0 === strpos($url, 'https://seofixkit.com/') && preg_match('/^[a-f0-9]{40,64}$/', $token) && preg_match('/^[A-Za-z0-9-]{8,64}$/', $connection)) {
				update_option(self::DASHBOARD, array('url' => $url, 'token' => $token, 'connection' => $connection), false);
			} else {
				delete_option(self::DASHBOARD);
			}
			delete_transient('seofixkit_dashboard_data');
		}
		if (is_array($params) && array_key_exists('ga4Id', $params)) {
			$id = is_string($params['ga4Id']) ? strtoupper(trim($params['ga4Id'])) : '';
			if (preg_match('/^G-[A-Z0-9]{4,15}$/', $id)) {
				update_option(self::GA4_ID, $id);
			} else {
				delete_option(self::GA4_ID);
			}
		}
		if (is_array($params) && array_key_exists('contentSignal', $params)) {
			$signal = self::clean_signal(is_string($params['contentSignal']) ? $params['contentSignal'] : '');
			if ('' !== $signal) {
				update_option(self::CONTENT_SIGNAL, $signal);
			} else {
				delete_option(self::CONTENT_SIGNAL);
			}
		}
		if (is_array($params) && array_key_exists('indexNowKey', $params)) {
			$key = is_string($params['indexNowKey']) ? $params['indexNowKey'] : '';
			if (preg_match('/^[A-Za-z0-9-]{8,128}$/', $key)) {
				update_option(self::INDEXNOW_KEY, $key);
			} else {
				delete_option(self::INDEXNOW_KEY);
			}
		}
		if (is_array($params) && array_key_exists('autoRedirects', $params)) {
			update_option(self::AUTO_REDIRECTS, $params['autoRedirects'] ? 'on' : 'off');
		}
		if (is_array($params) && array_key_exists('crawlCleanup', $params)) {
			$flags = array_values(array_intersect(array('attachments', 'feeds', 'replytocom'), is_array($params['crawlCleanup']) ? array_map('strval', $params['crawlCleanup']) : array()));
			if ($flags) {
				update_option(self::CRAWL_CLEANUP, $flags);
			} else {
				delete_option(self::CRAWL_CLEANUP);
			}
		}
		return self::site_settings_get();
	}

	// Serves the IndexNow key file at the site root, so Bing, Yandex, Seznam and Naver accept change notices for this site.
	public static function indexnow_key_file() {
		$key = (string) get_option(self::INDEXNOW_KEY, '');
		if ('' === $key) {
			return;
		}
		$path = (string) wp_parse_url(isset($_SERVER['REQUEST_URI']) ? wp_unslash($_SERVER['REQUEST_URI']) : '', PHP_URL_PATH);
		if ('/' . $key . '.txt' !== $path) {
			return;
		}
		status_header(200);
		header('Content-Type: text/plain; charset=utf-8');
		header('X-Robots-Tag: noindex');
		echo esc_html($key);
		exit;
	}

	// Serves the approved robots.txt in place of the one WordPress or an SEO plugin builds.
	public static function robots_txt($output, $public) {
		$text = (string) get_option(self::ROBOTS_TXT, '');
		$text = ('' !== trim($text) && $public) ? $text : $output;
		return $public ? self::with_signal($text) : $text;
	}

	private static function dashboard_setting($key) {
		$saved = get_option(self::DASHBOARD, array());
		return is_array($saved) && isset($saved[$key]) ? (string) $saved[$key] : '';
	}

	private static function ga4_id() {
		$id = (string) get_option(self::GA4_ID, '');
		return preg_match('/^G-[A-Z0-9]{4,15}$/', $id) ? $id : '';
	}

	// Another plugin that already adds Google Analytics, so the tag is not added twice.
	private static function ga4_elsewhere() {
		return defined('GOOGLESITEKIT_VERSION') || defined('MONSTERINSIGHTS_VERSION') || defined('EXACTMETRICS_VERSION') || function_exists('ga_google_analytics_init');
	}

	// Adds the Google Analytics 4 tag the owner chose in SEO Fix Kit, unless another plugin already adds one.
	public static function ga4_tag() {
		$id = self::ga4_id();
		if ('' === $id || is_admin() || self::ga4_elsewhere()) {
			return;
		}
		$src = 'https://www.googletagmanager.com/gtag/js?id=' . rawurlencode($id);
		$inline = "window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config'," . wp_json_encode($id) . ");";
		if (function_exists('wp_print_script_tag')) {
			wp_print_script_tag(array('async' => true, 'src' => $src));
			wp_print_inline_script_tag($inline);
			return;
		}
		echo '<script async src="' . esc_url($src) . '"></script><script>' . $inline . '</script>'; // phpcs:ignore WordPress.WP.EnqueuedResources.NonEnqueuedScript,WordPress.Security.EscapeOutput.OutputNotEscaped -- WordPress before 5.7; the ID is checked against G-[A-Z0-9] above.
	}

	public static function dashboard_setup() {
		if ('' === self::dashboard_setting('url') || !current_user_can('edit_posts')) {
			return;
		}
		wp_add_dashboard_widget('seofixkit_search', esc_html__('Google search, last 28 days (SEO Fix Kit)', 'seo-fix-kit-connector'), array(__CLASS__, 'dashboard_widget'));
	}

	private static function dashboard_data() {
		$cached = get_transient('seofixkit_dashboard_data');
		if (is_array($cached)) {
			return $cached;
		}
		$response = wp_remote_get(add_query_arg('connection', rawurlencode(self::dashboard_setting('connection')), self::dashboard_setting('url')), array(
			'timeout' => 8,
			'headers' => array('Authorization' => 'Bearer ' . self::dashboard_setting('token'), 'Accept' => 'application/json'),
		));
		if (is_wp_error($response)) {
			return array('error' => __('SEO Fix Kit did not answer. Try again later.', 'seo-fix-kit-connector'));
		}
		$data = json_decode((string) wp_remote_retrieve_body($response), true);
		if (200 !== (int) wp_remote_retrieve_response_code($response) || !is_array($data)) {
			$message = is_array($data) && isset($data['error']) ? (string) $data['error'] : __('Search data is not available right now.', 'seo-fix-kit-connector');
			return array('error' => $message);
		}
		set_transient('seofixkit_dashboard_data', $data, 6 * HOUR_IN_SECONDS);
		return $data;
	}

	private static function change_label($now, $before, $lower_is_better = false) {
		if (!is_numeric($now) || !is_numeric($before) || 0.0 === (float) $before) {
			return '';
		}
		$change = ((float) $now - (float) $before) / (float) $before * 100;
		$good = $lower_is_better ? $change < 0 : $change > 0;
		return sprintf('<span style="color:%s">%s%s%%</span>', $good ? '#1a7f37' : '#b32d2e', $change > 0 ? '+' : '', esc_html(number_format_i18n($change, 0)));
	}

	public static function dashboard_widget() {
		$data = self::dashboard_data();
		if (isset($data['error'])) {
			echo '<p>' . esc_html($data['error']) . '</p>';
			return;
		}
		$now = isset($data['current']) && is_array($data['current']) ? $data['current'] : array();
		$before = isset($data['previous']) && is_array($data['previous']) ? $data['previous'] : array();
		$cells = array(
			array(__('Clicks', 'seo-fix-kit-connector'), number_format_i18n((float) ($now['clicks'] ?? 0)), self::change_label($now['clicks'] ?? null, $before['clicks'] ?? null)),
			array(__('Impressions', 'seo-fix-kit-connector'), number_format_i18n((float) ($now['impressions'] ?? 0)), self::change_label($now['impressions'] ?? null, $before['impressions'] ?? null)),
			array(__('Click rate', 'seo-fix-kit-connector'), number_format_i18n((float) ($now['ctr'] ?? 0) * 100, 1) . '%', self::change_label($now['ctr'] ?? null, $before['ctr'] ?? null)),
			array(__('Average position', 'seo-fix-kit-connector'), number_format_i18n((float) ($now['position'] ?? 0), 1), self::change_label($now['position'] ?? null, $before['position'] ?? null, true)),
		);
		echo '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin-bottom:12px">';
		foreach ($cells as $cell) {
			echo '<div><div style="color:#646970">' . esc_html($cell[0]) . '</div><div style="font-size:20px;font-weight:600">' . esc_html($cell[1]) . '</div><div>' . wp_kses($cell[2], array('span' => array('style' => array()))) . '</div></div>';
		}
		echo '</div>';
		foreach (array('queries' => __('Top searches', 'seo-fix-kit-connector'), 'pages' => __('Top pages', 'seo-fix-kit-connector')) as $key => $label) {
			$rows = isset($data[$key]) && is_array($data[$key]) ? array_slice($data[$key], 0, 5) : array();
			if (!$rows) {
				continue;
			}
			echo '<h3>' . esc_html($label) . '</h3><ol>';
			foreach ($rows as $row) {
				$name = isset($row['key']) ? (string) $row['key'] : '';
				if ('pages' === $key) {
					$name = (string) wp_parse_url($name, PHP_URL_PATH);
				}
				echo '<li>' . esc_html($name) . ' <span style="color:#646970">' . esc_html(sprintf(
					/* translators: %s: number of clicks */
					_n('%s click', '%s clicks', (int) ($row['clicks'] ?? 0), 'seo-fix-kit-connector'),
					number_format_i18n((float) ($row['clicks'] ?? 0))
				)) . '</span></li>';
			}
			echo '</ol>';
		}
		if (!empty($data['reportUrl'])) {
			echo '<p><a href="' . esc_url($data['reportUrl']) . '" target="_blank" rel="noopener">' . esc_html__('Open in SEO Fix Kit', 'seo-fix-kit-connector') . '</a></p>';
		}
	}

	// Keeps only search, ai-input and ai-train set to yes or no, in that order.
	private static function clean_signal($value) {
		$found = array();
		foreach (preg_split('/[,;]+/', strtolower((string) $value)) as $part) {
			if ('' === trim($part)) {
				continue;
			}
			if (!preg_match('/^\s*(search|ai-input|ai-train)\s*=\s*(yes|no)\s*$/', $part, $m)) {
				return '';
			}
			$found[$m[1]] = $m[2];
		}
		$out = array();
		foreach (array('search', 'ai-input', 'ai-train') as $name) {
			if (isset($found[$name])) {
				$out[] = $name . '=' . $found[$name];
			}
		}
		return implode(', ', $out);
	}

	private static function content_signal() {
		return self::clean_signal(get_option(self::CONTENT_SIGNAL, ''));
	}

	// Adds the approved Content-Signal line to the User-agent: * group of robots.txt.
	private static function with_signal($text) {
		$signal = self::content_signal();
		if ('' === $signal || preg_match('/^\s*content-signal\s*:/im', $text)) {
			return $text;
		}
		$lines = explode("\n", (string) $text);
		foreach ($lines as $i => $line) {
			if (preg_match('/^\s*user-agent\s*:\s*\*\s*$/i', $line)) {
				array_splice($lines, $i + 1, 0, 'Content-Signal: ' . $signal);
				return implode("\n", $lines);
			}
		}
		return "User-agent: *\nContent-Signal: " . $signal . "\nAllow: /\n\n" . $text;
	}

	// Approved crawl cleanup: attachment pages go to their parent, feeds are noindexed, reply links lose replytocom.
	public static function crawl_cleanup() {
		$flags = self::cleanup_flags();
		if (!$flags || is_admin()) {
			return;
		}
		if (in_array('replytocom', $flags, true) && isset($_GET['replytocom'])) {
			wp_safe_redirect(remove_query_arg('replytocom'), 301, 'SEO Fix Kit');
			exit;
		}
		if (in_array('attachments', $flags, true) && is_attachment()) {
			$id = get_queried_object_id();
			$parent = wp_get_post_parent_id($id);
			$to = $parent ? get_permalink($parent) : wp_get_attachment_url($id);
			if ($to) {
				wp_safe_redirect($to, 301, 'SEO Fix Kit');
				exit;
			}
		}
		if (in_array('feeds', $flags, true) && is_feed() && !headers_sent()) {
			header('X-Robots-Tag: noindex, follow', true);
		}
	}

	public static function crawl_cleanup_head() {
		$flags = self::cleanup_flags();
		if (in_array('feeds', $flags, true)) {
			remove_action('wp_head', 'feed_links_extra', 3);
		}
		if (in_array('replytocom', $flags, true)) {
			add_filter('comment_reply_link', function ($link) {
				return preg_replace('/\?replytocom=\d+#/', '#', $link);
			});
		}
	}

	private static function request_path() {
		$uri = isset($_SERVER['REQUEST_URI']) ? sanitize_text_field(wp_unslash($_SERVER['REQUEST_URI'])) : '/';
		$path = (string) wp_parse_url($uri, PHP_URL_PATH);
		$path = '/' . trim($path, '/');
		return '/' === $path ? '/' : $path;
	}

	private static function clean_path($value) {
		$path = (string) wp_parse_url(trim((string) $value), PHP_URL_PATH);
		$path = '/' . trim($path, '/');
		return strlen($path) > 300 ? '' : $path;
	}

	// Sends approved redirects, and keeps a short log of addresses that 404 so they can be redirected.
	public static function redirects() {
		if (is_admin() || wp_doing_ajax() || wp_doing_cron()) {
			return;
		}
		$path = self::request_path();
		$map = get_option(self::REDIRECTS, array());
		if (is_array($map) && isset($map[$path]['to'])) {
			$code = 302 === (int) $map[$path]['code'] ? 302 : 301;
			wp_safe_redirect($map[$path]['to'], $code, 'SEO Fix Kit');
			exit;
		}
		if (!is_404() || strlen($path) > 300 || preg_match('#(\.(php|env|git|bak|sql|ini|log)$)|wp-login|xmlrpc|/\.well-known/#i', $path)) {
			return;
		}
		$log = get_option(self::NOT_FOUND, array());
		$log = is_array($log) ? $log : array();
		$entry = isset($log[$path]) && is_array($log[$path]) ? $log[$path] : array('hits' => 0, 'first' => gmdate('c'), 'referrer' => '');
		$entry['hits'] = (int) $entry['hits'] + 1;
		$entry['last'] = gmdate('c');
		$referrer = wp_get_raw_referer();
		if ($referrer) {
			$entry['referrer'] = substr(esc_url_raw($referrer), 0, 300);
		}
		$log[$path] = $entry;
		if (count($log) > 500) {
			uasort($log, function ($a, $b) {
				return strcmp((string) $a['last'], (string) $b['last']);
			});
			$log = array_slice($log, -500, null, true);
		}
		update_option(self::NOT_FOUND, $log, false);
	}

	private static function live_link($post) {
		$post = get_post($post);
		if (!$post || 'publish' !== $post->post_status || !is_post_type_viewable($post->post_type)) {
			return '';
		}
		return (string) get_permalink($post);
	}

	public static function remember_link($post_id) {
		$link = self::live_link($post_id);
		if ('' !== $link) {
			self::$old_links[(int) $post_id] = $link;
		}
	}

	// When a published address changes, the old one gets a 301 to the new one straight away; when a page goes offline, its address is queued with the 404s so it can be redirected.
	public static function link_changed($post_id, $after, $before) {
		$post_id = (int) $post_id;
		if (!isset(self::$old_links[$post_id]) || wp_is_post_revision($post_id) || wp_is_post_autosave($post_id)) {
			return;
		}
		$old = self::$old_links[$post_id];
		unset(self::$old_links[$post_id]);
		$from = self::clean_path($old);
		if ('' === $from || '/' === $from) {
			return;
		}
		$new = self::live_link($after);
		if ('' === $new) {
			self::queue_gone($from, 'unpublished');
			return;
		}
		$to_path = self::clean_path($new);
		if ($to_path === $from || 'off' === get_option(self::AUTO_REDIRECTS, 'on')) {
			return;
		}
		$map = get_option(self::REDIRECTS, array());
		$map = is_array($map) ? $map : array();
		unset($map[$to_path]);
		foreach ($map as $path => $rule) {
			if (isset($rule['to']) && self::clean_path($rule['to']) === $from) {
				$map[$path]['to'] = $new;
			}
		}
		$map[$from] = array('to' => $new, 'code' => 301, 'source' => 'url-change', 'created' => gmdate('c'));
		update_option(self::REDIRECTS, $map, true);
	}

	public static function link_gone($post_id) {
		$link = self::live_link($post_id);
		$path = '' === $link ? '' : self::clean_path($link);
		if ('' !== $path && '/' !== $path) {
			self::queue_gone($path, 'trashed');
		}
	}

	public static function link_back($post_id) {
		$post = get_post($post_id);
		if (!$post) {
			return;
		}
		$log = get_option(self::NOT_FOUND, array());
		$path = self::clean_path((string) get_permalink($post));
		if (is_array($log) && isset($log[$path]) && !empty($log[$path]['reason'])) {
			unset($log[$path]);
			update_option(self::NOT_FOUND, $log, false);
		}
	}

	private static function queue_gone($path, $reason) {
		$map = get_option(self::REDIRECTS, array());
		if (is_array($map) && isset($map[$path])) {
			return;
		}
		$log = get_option(self::NOT_FOUND, array());
		$log = is_array($log) ? $log : array();
		$entry = isset($log[$path]) && is_array($log[$path]) ? $log[$path] : array('hits' => 0, 'first' => gmdate('c'), 'referrer' => '');
		$entry['last'] = gmdate('c');
		$entry['reason'] = $reason;
		$log[$path] = $entry;
		update_option(self::NOT_FOUND, $log, false);
	}

	public static function not_found_list() {
		$log = get_option(self::NOT_FOUND, array());
		$out = array();
		foreach (is_array($log) ? $log : array() as $path => $entry) {
			$out[] = array('path' => (string) $path, 'hits' => (int) $entry['hits'], 'last' => (string) $entry['last'], 'referrer' => (string) $entry['referrer'], 'reason' => isset($entry['reason']) ? (string) $entry['reason'] : '');
		}
		usort($out, function ($a, $b) {
			return ('' !== $b['reason']) - ('' !== $a['reason']) ?: $b['hits'] - $a['hits'];
		});
		return array('items' => array_slice($out, 0, 200));
	}

	public static function not_found_clear() {
		delete_option(self::NOT_FOUND);
		return array('items' => array());
	}

	public static function redirect_list() {
		$map = get_option(self::REDIRECTS, array());
		$out = array();
		foreach (is_array($map) ? $map : array() as $from => $rule) {
			$out[] = array('from' => (string) $from, 'to' => (string) $rule['to'], 'code' => (int) $rule['code'], 'source' => isset($rule['source']) ? (string) $rule['source'] : '', 'created' => isset($rule['created']) ? (string) $rule['created'] : '');
		}
		return array('redirects' => $out);
	}

	public static function redirect_save($request) {
		$map = get_option(self::REDIRECTS, array());
		$map = is_array($map) ? $map : array();
		$home = wp_parse_url(home_url('/'), PHP_URL_HOST);
		$log = get_option(self::NOT_FOUND, array());
		$log = is_array($log) ? $log : array();
		foreach (array_slice((array) $request['redirects'], 0, 200) as $rule) {
			$from = self::clean_path(isset($rule['from']) ? $rule['from'] : '');
			if ('' === $from || '/' === $from) {
				return new WP_Error('seofixkit_bad_redirect', 'A redirect needs a path to send from.', array('status' => 400));
			}
			$to = isset($rule['to']) ? esc_url_raw((string) $rule['to'], array('http', 'https')) : '';
			if ('' === $to) {
				unset($map[$from]);
				continue;
			}
			if (wp_parse_url($to, PHP_URL_HOST) !== $home || self::clean_path($to) === $from) {
				return new WP_Error('seofixkit_bad_redirect', 'Redirects must point to another page on this site.', array('status' => 400));
			}
			$map[$from] = array('to' => $to, 'code' => isset($rule['code']) && 302 === (int) $rule['code'] ? 302 : 301);
			unset($log[$from]);
		}
		update_option(self::REDIRECTS, $map, true);
		update_option(self::NOT_FOUND, $log, false);
		return self::redirect_list();
	}

	public static function site_schema_get() {
		return array('jsonLd' => (string) get_option(self::SITE_SCHEMA, ''));
	}

	public static function site_schema_save($request) {
		$value = trim((string) $request['jsonLd']);
		if ('' === $value) {
			delete_option(self::SITE_SCHEMA);
			return self::site_schema_get();
		}
		$decoded = json_decode($value, true);
		if (!is_array($decoded)) {
			return new WP_Error('seofixkit_bad_json', 'The structured data is not valid JSON.', array('status' => 400));
		}
		update_option(self::SITE_SCHEMA, wp_json_encode($decoded, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP), true);
		return self::site_schema_get();
	}

	public static function site_schema() {
		$json = (string) get_option(self::SITE_SCHEMA, '');
		if ('' !== $json && is_array(json_decode($json, true))) {
			echo '<script type="application/ld+json">' . $json . '</script>' . "\n"; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- stored with JSON_HEX_TAG, so it cannot close the script tag.
		}
	}

	public static function ability_category() {
		if (function_exists('wp_register_ability_category')) {
			wp_register_ability_category('seofixkit', array(
				'label' => 'SEO Fix Kit',
				'description' => 'Read and change page SEO fields, 404s and redirects.',
			));
		}
	}

	private static function page_input() {
		return array(
			'type' => 'object',
			'properties' => array('url' => array('type' => 'string', 'description' => 'The full address of a post or page on this site.')),
			'required' => array('url'),
		);
	}

	private static function ability_page($input) {
		$found = self::resolve(array('url' => isset($input['url']) ? (string) $input['url'] : ''));
		return is_wp_error($found) ? $found : (int) $found['id'];
	}

	public static function abilities() {
		if (!function_exists('wp_register_ability')) {
			return;
		}
		$read_meta = array('public' => true, 'annotations' => array('readonly' => true), 'mcp' => array('public' => true, 'type' => 'tool'));
		$write_meta = array('public' => true, 'annotations' => array('readonly' => false, 'destructive' => false, 'idempotent' => true), 'mcp' => array('public' => true, 'type' => 'tool'));
		wp_register_ability('seofixkit/get-seo-fields', array(
			'label' => 'Get page SEO fields',
			'description' => 'Returns the title, meta description, canonical URL, social share fields and structured data of a post or page, as your SEO plugin stores them.',
			'category' => 'seofixkit',
			'input_schema' => self::page_input(),
			'execute_callback' => function ($input) {
				$id = self::ability_page($input);
				return is_wp_error($id) ? $id : array('id' => $id, 'seoPlugin' => self::seo_plugin(), 'fields' => self::get_fields($id));
			},
			'permission_callback' => function () {
				return current_user_can('edit_posts');
			},
			'meta' => $read_meta,
		));
		wp_register_ability('seofixkit/set-seo-fields', array(
			'label' => 'Set page SEO fields',
			'description' => 'Sets the title, meta description or canonical URL of a post or page. Pass an empty string to clear a field. Ask the site owner before changing a live page.',
			'category' => 'seofixkit',
			'input_schema' => array(
				'type' => 'object',
				'properties' => array(
					'url' => array('type' => 'string'),
					'title' => array('type' => 'string', 'maxLength' => 300),
					'description' => array('type' => 'string', 'maxLength' => 500),
					'canonical' => array('type' => 'string', 'maxLength' => 2000),
				),
				'required' => array('url'),
			),
			'execute_callback' => function ($input) {
				$id = self::ability_page($input);
				if (is_wp_error($id)) {
					return $id;
				}
				$fields = array();
				foreach (array('title', 'description', 'canonical') as $field) {
					if (isset($input[$field])) {
						$fields[$field] = (string) $input[$field];
					}
				}
				if (!$fields) {
					return new WP_Error('seofixkit_nothing', 'Pass a title, description or canonical to set.', array('status' => 400));
				}
				return self::write(array('id' => $id, 'fields' => $fields));
			},
			'permission_callback' => function ($input) {
				$id = self::ability_page(is_array($input) ? $input : array());
				return !is_wp_error($id) && current_user_can('edit_post', $id);
			},
			'meta' => $write_meta,
		));
		wp_register_ability('seofixkit/list-404s', array(
			'label' => 'List addresses that return 404',
			'description' => 'Returns the most-hit addresses on this site that answered 404, with hit counts and the page that linked to them.',
			'category' => 'seofixkit',
			'input_schema' => array('type' => 'object', 'properties' => new stdClass()),
			'execute_callback' => function () {
				return self::not_found_list();
			},
			'permission_callback' => array(__CLASS__, 'can_manage'),
			'meta' => $read_meta,
		));
		wp_register_ability('seofixkit/add-redirect', array(
			'label' => 'Add a redirect',
			'description' => 'Redirects a path on this site to another page on this site (301 by default). Ask the site owner first.',
			'category' => 'seofixkit',
			'input_schema' => array(
				'type' => 'object',
				'properties' => array(
					'from' => array('type' => 'string', 'description' => 'Path to redirect, like /old-page'),
					'to' => array('type' => 'string', 'description' => 'Full address of the page to send visitors to'),
					'code' => array('type' => 'integer', 'enum' => array(301, 302)),
				),
				'required' => array('from', 'to'),
			),
			'execute_callback' => function ($input) {
				return self::redirect_save(array('redirects' => array(array(
					'from' => isset($input['from']) ? (string) $input['from'] : '',
					'to' => isset($input['to']) ? (string) $input['to'] : '',
					'code' => isset($input['code']) ? (int) $input['code'] : 301,
				))));
			},
			'permission_callback' => array(__CLASS__, 'can_manage'),
			'meta' => $write_meta,
		));
	}

	public static function can_edit($request) {
		$id = absint($request['id']);
		return $id > 0 && get_post($id) && current_user_can('edit_post', $id);
	}

	public static function resolve($request) {
		$url = esc_url_raw((string) $request['url']);
		$home = trailingslashit(home_url('/'));
		$id = 0;
		if (untrailingslashit($url) === untrailingslashit($home)) {
			if ('page' !== get_option('show_on_front')) {
				return new WP_Error('seofixkit_home_posts', 'The home page lists your latest posts, so it has no page to edit. Set its title in your SEO plugin settings.', array('status' => 404));
			}
			$id = (int) get_option('page_on_front');
		} else {
			$id = url_to_postid($url);
		}
		if (!$id || !get_post($id)) {
			return new WP_Error('seofixkit_not_found', 'No post or page at this URL.', array('status' => 404));
		}
		if (!current_user_can('edit_post', $id)) {
			return new WP_Error('seofixkit_forbidden', 'This WordPress user cannot edit that page.', array('status' => 403));
		}
		return array(
			'id' => $id,
			'type' => get_post_type($id),
			'title' => html_entity_decode(get_the_title($id), ENT_QUOTES, 'UTF-8'),
			'editLink' => get_edit_post_link($id, 'raw'),
			'seoPlugin' => self::seo_plugin(),
			'version' => '${WORDPRESS_PLUGIN_VERSION}',
		);
	}

	private static function aioseo_map() {
		return array(
			'title' => 'title',
			'description' => 'description',
			'canonical' => 'canonical_url',
			'og:title' => 'og_title',
			'og:description' => 'og_description',
			'og:image' => 'og_image_custom_url',
		);
	}

	public static function get_fields($id) {
		$plugin = self::seo_plugin();
		$out = array();
		if ('aioseo' === $plugin) {
			$post = \AIOSEO\Plugin\Common\Models\Post::getPost($id);
			foreach (self::aioseo_map() as $field => $column) {
				$out[$field] = isset($post->$column) ? (string) $post->$column : '';
			}
		} else {
			foreach (self::meta_keys($plugin) as $field => $key) {
				if ('jsonLd' !== $field) {
					$out[$field] = (string) get_post_meta($id, $key, true);
				}
			}
		}
		$out['jsonLd'] = (string) get_post_meta($id, '_seofixkit_json_ld', true);
		$out['robots'] = self::get_robots($id, $plugin);
		return $out;
	}

	private static function robots_text($noindex, $nofollow) {
		if (null === $noindex && null === $nofollow) {
			return '';
		}
		return ($noindex ? 'noindex' : 'index') . ', ' . ($nofollow ? 'nofollow' : 'follow');
	}

	public static function get_robots($id, $plugin) {
		if ('yoast' === $plugin) {
			$index = (string) get_post_meta($id, '_yoast_wpseo_meta-robots-noindex', true);
			$follow = (string) get_post_meta($id, '_yoast_wpseo_meta-robots-nofollow', true);
			return self::robots_text('' === $index ? null : '1' === $index, '' === $follow && '' === $index ? null : '1' === $follow);
		}
		if ('rankmath' === $plugin) {
			$robots = (array) get_post_meta($id, 'rank_math_robots', true);
			$robots = array_filter($robots);
			return $robots ? self::robots_text(in_array('noindex', $robots, true), in_array('nofollow', $robots, true)) : '';
		}
		if ('seopress' === $plugin) {
			$index = (string) get_post_meta($id, '_seopress_robots_index', true);
			$follow = (string) get_post_meta($id, '_seopress_robots_follow', true);
			return '' === $index && '' === $follow ? '' : self::robots_text('yes' === $index, 'yes' === $follow);
		}
		if ('tsf' === $plugin) {
			$index = (string) get_post_meta($id, '_genesis_noindex', true);
			$follow = (string) get_post_meta($id, '_genesis_nofollow', true);
			return '' === $index && '' === $follow ? '' : self::robots_text('1' === $index, '1' === $follow);
		}
		if ('aioseo' === $plugin) {
			$post = \AIOSEO\Plugin\Common\Models\Post::getPost($id);
			if (!$post->exists() || !empty($post->robots_default)) {
				return '';
			}
			return self::robots_text(!empty($post->robots_noindex), !empty($post->robots_nofollow));
		}
		return (string) get_post_meta($id, '_seofixkit_robots', true);
	}

	private static function set_robots($id, $plugin, $value) {
		$value = strtolower((string) $value);
		$clear = '' === $value;
		$noindex = false !== strpos($value, 'noindex');
		$nofollow = false !== strpos($value, 'nofollow');
		if ('yoast' === $plugin) {
			if ($clear) {
				delete_post_meta($id, '_yoast_wpseo_meta-robots-noindex');
				delete_post_meta($id, '_yoast_wpseo_meta-robots-nofollow');
			} else {
				update_post_meta($id, '_yoast_wpseo_meta-robots-noindex', $noindex ? '1' : '2');
				update_post_meta($id, '_yoast_wpseo_meta-robots-nofollow', $nofollow ? '1' : '0');
			}
		} elseif ('rankmath' === $plugin) {
			if ($clear) {
				delete_post_meta($id, 'rank_math_robots');
			} else {
				update_post_meta($id, 'rank_math_robots', array($noindex ? 'noindex' : 'index', $nofollow ? 'nofollow' : 'follow'));
			}
		} elseif ('seopress' === $plugin) {
			if ($clear || !$noindex) {
				delete_post_meta($id, '_seopress_robots_index');
			} else {
				update_post_meta($id, '_seopress_robots_index', 'yes');
			}
			if ($clear || !$nofollow) {
				delete_post_meta($id, '_seopress_robots_follow');
			} else {
				update_post_meta($id, '_seopress_robots_follow', 'yes');
			}
		} elseif ('tsf' === $plugin) {
			if ($clear || !$noindex) {
				delete_post_meta($id, '_genesis_noindex');
			} else {
				update_post_meta($id, '_genesis_noindex', '1');
			}
			if ($clear || !$nofollow) {
				delete_post_meta($id, '_genesis_nofollow');
			} else {
				update_post_meta($id, '_genesis_nofollow', '1');
			}
		} elseif ('aioseo' === $plugin) {
			$post = \AIOSEO\Plugin\Common\Models\Post::getPost($id);
			if (!$post->exists()) {
				$post->post_id = $id;
			}
			$post->robots_default = $clear;
			$post->robots_noindex = !$clear && $noindex;
			$post->robots_nofollow = !$clear && $nofollow;
			$post->save();
		} elseif ($clear) {
			delete_post_meta($id, '_seofixkit_robots');
		} else {
			update_post_meta($id, '_seofixkit_robots', self::robots_text($noindex, $nofollow));
		}
	}

	public static function robots_directives($robots) {
		if ('' !== self::seo_plugin() || (!is_singular() && !is_front_page())) {
			return $robots;
		}
		$id = get_queried_object_id();
		$value = $id ? (string) get_post_meta($id, '_seofixkit_robots', true) : '';
		if ('' === $value) {
			return $robots;
		}
		unset($robots['index'], $robots['noindex'], $robots['follow'], $robots['nofollow']);
		$robots[false !== strpos($value, 'noindex') ? 'noindex' : 'index'] = true;
		$robots[false !== strpos($value, 'nofollow') ? 'nofollow' : 'follow'] = true;
		return $robots;
	}

	public static function read($request) {
		$id = absint($request['id']);
		$out = array('id' => $id, 'seoPlugin' => self::seo_plugin(), 'fields' => self::get_fields($id));
		if (!empty($request['alts'])) {
			$out['alts'] = self::get_alts($id, (array) $request['alts']);
		}
		return $out;
	}

	private static function image_key($src) {
		$src = strtok(WP_Http::make_absolute_url(html_entity_decode((string) $src, ENT_QUOTES, 'UTF-8'), home_url('/')), '#');
		return strtolower(set_url_scheme((string) $src, 'https'));
	}

	private static function unsized($src) {
		return preg_replace('/-\d+x\d+(?=\.[a-z0-9]+$)/i', '', (string) strtok((string) $src, '?'));
	}

	private static function same_image($a, $b) {
		$x = self::image_key($a);
		$y = self::image_key($b);
		return $x === $y || self::unsized($x) === self::unsized($y);
	}

	// Finds an image in post content by its address and, when $alt is a string, sets its alt text.
	private static function content_alt($content, $src, $alt = null) {
		$result = array('found' => false, 'alt' => null, 'html' => $content);
		if (!class_exists('WP_HTML_Tag_Processor')) {
			return $result;
		}
		$tags = new WP_HTML_Tag_Processor($content);
		while ($tags->next_tag('img')) {
			$tag_src = (string) $tags->get_attribute('src');
			if ('' === $tag_src || !self::same_image($tag_src, $src)) {
				continue;
			}
			if (!$result['found']) {
				$current = $tags->get_attribute('alt');
				$result['alt'] = is_string($current) ? $current : null;
			}
			$result['found'] = true;
			if (null === $alt) {
				break;
			}
			$tags->set_attribute('alt', $alt);
		}
		$result['html'] = $tags->get_updated_html();
		return $result;
	}

	private static function attachment_for($src) {
		return (int) attachment_url_to_postid(self::unsized(self::image_key($src)));
	}

	public static function get_alts($id, $srcs) {
		$content = (string) get_post_field('post_content', $id);
		$out = array();
		foreach (array_slice($srcs, 0, 100) as $src) {
			$hit = self::content_alt($content, (string) $src);
			if ($hit['found']) {
				$out[] = array('src' => (string) $src, 'found' => true, 'alt' => $hit['alt']);
				continue;
			}
			$attachment = self::attachment_for($src);
			$alt = $attachment ? get_post_meta($attachment, '_wp_attachment_image_alt', true) : null;
			$out[] = array('src' => (string) $src, 'found' => $attachment > 0, 'alt' => is_string($alt) && '' !== $alt ? $alt : null);
		}
		return $out;
	}

	private static function write_alts($id, $alts) {
		$content = (string) get_post_field('post_content', $id);
		$updated = $content;
		$attachments = array();
		foreach ($alts as $src => $alt) {
			$hit = self::content_alt($updated, $src, $alt);
			if ($hit['found']) {
				$updated = $hit['html'];
				continue;
			}
			$attachment = self::attachment_for($src);
			if (!$attachment || !current_user_can('edit_post', $attachment)) {
				return new WP_Error('seofixkit_no_image', 'That image is not in this page or in the media library.', array('status' => 404));
			}
			$attachments[$attachment] = $alt;
		}
		if ($updated !== $content) {
			$saved = wp_update_post(array('ID' => $id, 'post_content' => wp_slash($updated)), true);
			if (is_wp_error($saved)) {
				return $saved;
			}
		}
		foreach ($attachments as $attachment => $alt) {
			update_post_meta($attachment, '_wp_attachment_image_alt', wp_slash($alt));
		}
		return true;
	}

	private static function clean($field, $value) {
		if (null === $value || '' === $value) {
			return '';
		}
		$value = (string) $value;
		if ('canonical' === $field || 'og:image' === $field) {
			return esc_url_raw($value, array('http', 'https'));
		}
		if ('jsonLd' === $field) {
			$decoded = json_decode($value, true);
			if (!is_array($decoded)) {
				return null;
			}
			return wp_json_encode($decoded, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP);
		}
		if ('description' === $field || 'og:description' === $field) {
			return sanitize_textarea_field($value);
		}
		return sanitize_text_field($value);
	}

	public static function write($request) {
		$id = absint($request['id']);
		$fields = (array) $request['fields'];
		$plugin = self::seo_plugin();
		$clean = array();
		$alts = array();
		$robots = null;
		foreach ($fields as $field => $value) {
			if ('robots' === $field) {
				if (in_array($plugin, self::HAND_EDIT_PLUGINS, true)) {
					return new WP_Error('seofixkit_other_seo_plugin', 'Another SEO plugin prints the robots tag. Change it in that plugin for this page.', array('status' => 409));
				}
				$robots = sanitize_text_field((string) $value);
				continue;
			}
			if (0 === strpos((string) $field, 'alt:')) {
				$alts[substr((string) $field, 4)] = sanitize_text_field((string) $value);
				continue;
			}
			if (!in_array($field, self::FIELDS, true)) {
				return new WP_Error('seofixkit_bad_field', 'Unknown field ' . sanitize_key($field), array('status' => 400));
			}
			if ('jsonLd' !== $field && in_array($plugin, self::HAND_EDIT_PLUGINS, true)) {
				return new WP_Error('seofixkit_other_seo_plugin', 'Another SEO plugin prints this tag. Change it in that plugin for this page.', array('status' => 409));
			}
			$cleaned = self::clean($field, $value);
			if (null === $cleaned) {
				return new WP_Error('seofixkit_bad_json', 'The structured data is not valid JSON.', array('status' => 400));
			}
			$clean[$field] = $cleaned;
		}
		if ($alts) {
			$written = self::write_alts($id, $alts);
			if (is_wp_error($written)) {
				return $written;
			}
		}
		if ('aioseo' === $plugin) {
			$post = \AIOSEO\Plugin\Common\Models\Post::getPost($id);
			if (!$post->exists()) {
				$post->post_id = $id;
			}
			foreach (self::aioseo_map() as $field => $column) {
				if (array_key_exists($field, $clean)) {
					$post->$column = '' === $clean[$field] ? null : $clean[$field];
				}
			}
			$post->save();
		}
		$keys = self::meta_keys($plugin);
		foreach ($clean as $field => $value) {
			if ('aioseo' === $plugin && 'jsonLd' !== $field) {
				continue;
			}
			if ('' === $value) {
				delete_post_meta($id, $keys[$field]);
			} else {
				update_post_meta($id, $keys[$field], wp_slash($value));
			}
		}
		if (null !== $robots) {
			self::set_robots($id, $plugin, $robots);
		}
		clean_post_cache($id);
		do_action('seofixkit_fields_updated', $id, $clean);
		return self::read($request);
	}

	public static function menu() {
		add_management_page(
			__('SEO Fix Kit', 'seo-fix-kit-connector'),
			__('SEO Fix Kit', 'seo-fix-kit-connector'),
			'manage_options',
			self::PAGE,
			array(__CLASS__, 'render_page')
		);
	}

	private static function update_info() {
		$info = get_site_transient(self::UPDATE_INFO);
		if (false === $info) {
			$info = array();
			$response = wp_remote_get(self::SERVICE . '/downloads/seo-fix-kit-connector.json', array('timeout' => 5));
			if (!is_wp_error($response) && 200 === (int) wp_remote_retrieve_response_code($response)) {
				$data = json_decode(wp_remote_retrieve_body($response), true);
				if (is_array($data) && !empty($data['version']) && is_string($data['version']) && !empty($data['package']) && 0 === strpos((string) $data['package'], self::SERVICE . '/')) {
					$info = array(
						'version' => sanitize_text_field($data['version']),
						'package' => esc_url_raw($data['package']),
						'tested' => isset($data['tested']) ? sanitize_text_field((string) $data['tested']) : '',
						'requires_php' => isset($data['requires_php']) ? sanitize_text_field((string) $data['requires_php']) : '',
					);
				}
			}
			set_site_transient(self::UPDATE_INFO, $info, 12 * HOUR_IN_SECONDS);
		}
		return is_array($info) ? $info : array();
	}

	private static function update_offer() {
		$info = self::update_info();
		if (empty($info['version']) || !version_compare($info['version'], self::VERSION_TAG, '>')) {
			return null;
		}
		return array(
			'id' => self::SERVICE . '/',
			'slug' => 'seo-fix-kit-connector',
			'plugin' => plugin_basename(__FILE__),
			'version' => $info['version'],
			'new_version' => $info['version'],
			'url' => self::SERVICE . '/',
			'package' => $info['package'],
			'tested' => $info['tested'],
			'requires_php' => $info['requires_php'],
		);
	}

	public static function update_check($update, $plugin_data, $plugin_file) {
		if ($plugin_file !== plugin_basename(__FILE__)) {
			return $update;
		}
		$offer = self::update_offer();
		return $offer ? $offer : $update;
	}

	public static function update_transient($transient) {
		if (version_compare(get_bloginfo('version'), '5.8', '>=') || !is_object($transient)) {
			return $transient;
		}
		$offer = self::update_offer();
		if ($offer) {
			if (!isset($transient->response) || !is_array($transient->response)) {
				$transient->response = array();
			}
			$transient->response[plugin_basename(__FILE__)] = (object) $offer;
		}
		return $transient;
	}

	public static function action_links($links) {
		$url = admin_url('tools.php?page=' . self::PAGE);
		array_unshift($links, '<a href="' . esc_url($url) . '">' . esc_html__('Check my site', 'seo-fix-kit-connector') . '</a>');
		return $links;
	}

	public static function run_check() {
		if (!current_user_can('manage_options')) {
			wp_die(esc_html__('You are not allowed to run this check.', 'seo-fix-kit-connector'));
		}
		check_admin_referer('seofixkit_check');
		$response = wp_remote_post(self::SERVICE . '/api/public-check', array(
			'timeout' => 90,
			'headers' => array('content-type' => 'application/json'),
			'body' => wp_json_encode(array('url' => home_url('/'))),
		));
		if (is_wp_error($response)) {
			$result = array('error' => $response->get_error_message());
		} else {
			$body = json_decode(wp_remote_retrieve_body($response), true);
			$result = is_array($body) ? $body : array('error' => __('SEO Fix Kit sent an answer this plugin could not read.', 'seo-fix-kit-connector'));
			if (wp_remote_retrieve_response_code($response) >= 400 && empty($result['error'])) {
				$result['error'] = __('SEO Fix Kit could not check the site right now. Try again in a few minutes.', 'seo-fix-kit-connector');
			}
		}
		$result['checkedAt'] = time();
		update_option(self::RESULT, $result, false);
		wp_safe_redirect(admin_url('tools.php?page=' . self::PAGE));
		exit;
	}

	private static function finding_label($finding) {
		if (!empty($finding['title'])) {
			return (string) $finding['title'];
		}
		$area = isset($finding['area']) ? (string) $finding['area'] : '';
		return sprintf(
			/* translators: %s: area of the site, such as Structured data */
			__('A problem in %s', 'seo-fix-kit-connector'),
			$area
		);
	}

	public static function render_page() {
		if (!current_user_can('manage_options')) {
			return;
		}
		$result = get_option(self::RESULT);
		$audit = add_query_arg(array('url' => home_url('/'), 'ref' => 'wordpress'), self::SERVICE . '/');
		echo '<div class="wrap"><h1>' . esc_html__('SEO Fix Kit', 'seo-fix-kit-connector') . '</h1>';
		echo '<p>' . esc_html__('Check your home page in a real browser for Google and AI search problems.', 'seo-fix-kit-connector') . '</p>';
		echo '<p>' . sprintf(
			/* translators: %s: link to the SEO Fix Kit privacy policy */
			esc_html__('Pressing the button sends your home page address to SEO Fix Kit, which loads the page and sends back a score. Nothing is sent before you press it. %s', 'seo-fix-kit-connector'),
			'<a href="' . esc_url(self::SERVICE . '/privacy') . '" target="_blank" rel="noopener">' . esc_html__('Privacy policy', 'seo-fix-kit-connector') . '</a>'
		) . '</p>';
		echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '">';
		echo '<input type="hidden" name="action" value="seofixkit_check" />';
		wp_nonce_field('seofixkit_check');
		submit_button(__('Check my home page', 'seo-fix-kit-connector'), 'primary', 'submit', false);
		echo ' <span class="description">' . esc_html__('Takes up to a minute.', 'seo-fix-kit-connector') . '</span>';
		echo '</form>';
		echo '<h2>' . esc_html__('Live content score in the block editor', 'seo-fix-kit-connector') . '</h2>';
		echo '<p>' . esc_html__('Open any post in the block editor and choose "SEO Fix Kit content score" in the top bar. Each editor pastes their own API key there; it is stored for that WordPress user only. Site owners can instead define SEOFIXKIT_API_KEY in wp-config.php.', 'seo-fix-kit-connector') . '</p>';
		if (is_array($result)) {
			echo '<hr />';
			if (!empty($result['error'])) {
				echo '<div class="notice notice-error inline"><p>' . esc_html((string) $result['error']) . '</p></div>';
			} else {
				$issues = isset($result['issues']) && is_array($result['issues']) ? $result['issues'] : array();
				echo '<h2>' . sprintf(
					/* translators: %d: SEO score from 0 to 100 */
					esc_html__('Score: %d out of 100', 'seo-fix-kit-connector'),
					isset($result['score']) ? (int) $result['score'] : 0
				) . '</h2>';
				echo '<p>' . sprintf(
					/* translators: 1: critical problems, 2: warnings, 3: notices */
					esc_html__('%1$d critical, %2$d warnings, %3$d notices.', 'seo-fix-kit-connector'),
					isset($issues['critical']) ? (int) $issues['critical'] : 0,
					isset($issues['warnings']) ? (int) $issues['warnings'] : 0,
					isset($issues['notices']) ? (int) $issues['notices'] : 0
				) . '</p>';
				if (!empty($result['findings']) && is_array($result['findings'])) {
					echo '<ul class="ul-disc">';
					foreach (array_slice($result['findings'], 0, 10) as $finding) {
						if (is_array($finding)) {
							$severity = isset($finding['severity']) ? (string) $finding['severity'] : '';
							echo '<li><strong>' . esc_html(ucfirst($severity)) . ':</strong> ' . esc_html(self::finding_label($finding)) . '</li>';
						}
					}
					echo '</ul>';
				}
				if (!empty($result['checkedAt'])) {
					echo '<p class="description">' . sprintf(
						/* translators: %s: date and time of the check */
						esc_html__('Checked %s.', 'seo-fix-kit-connector'),
						esc_html(wp_date(get_option('date_format') . ' ' . get_option('time_format'), (int) $result['checkedAt']))
					) . '</p>';
				}
			}
			echo '<p><a class="button" href="' . esc_url($audit) . '" target="_blank" rel="noopener">' . esc_html__('Audit the whole site at seofixkit.com', 'seo-fix-kit-connector') . '</a></p>';
		}
		echo '</div>';
	}

	public static function document_title($title) {
		if ('' !== self::seo_plugin() || !is_singular()) {
			return $title;
		}
		$own = get_post_meta(get_queried_object_id(), '_seofixkit_title', true);
		return '' !== $own ? $own : $title;
	}

	private static function wants_markdown() {
		$accept = isset($_SERVER['HTTP_ACCEPT']) ? sanitize_text_field(wp_unslash($_SERVER['HTTP_ACCEPT'])) : '';
		return false !== stripos($accept, 'text/markdown');
	}

	public static function sitemap_url() {
		$plugin = self::seo_plugin();
		if ('yoast' === $plugin || 'rankmath' === $plugin) {
			return home_url('/sitemap_index.xml');
		}
		if ('seopress' === $plugin) {
			return home_url('/sitemaps.xml');
		}
		if ('aioseo' === $plugin || 'tsf' === $plugin) {
			return home_url('/sitemap.xml');
		}
		return function_exists('get_sitemap_url') ? get_sitemap_url('index') : home_url('/wp-sitemap.xml');
	}

	// Tell AI agents the page also comes as Markdown, and where the sitemap is.
	public static function agent_headers() {
		if (is_admin() || headers_sent()) {
			return;
		}
		header('Vary: Accept', false);
		$signal = self::content_signal();
		if ('' !== $signal) {
			header('Content-Signal: ' . $signal);
		}
		if (is_singular() && 'publish' === get_post_status(get_queried_object_id())) {
			header('Link: <' . esc_url_raw(get_permalink(get_queried_object_id())) . '>; rel="alternate"; type="text/markdown"', false);
		}
		$path = isset($_SERVER['REQUEST_URI']) ? (string) wp_parse_url(sanitize_text_field(wp_unslash($_SERVER['REQUEST_URI'])), PHP_URL_PATH) : '';
		$home = (string) wp_parse_url(home_url('/'), PHP_URL_PATH);
		$sitemap = self::sitemap_url();
		if ($sitemap && rtrim($path, '/') === rtrim($home, '/')) {
			header('Link: <' . esc_url_raw($sitemap) . '>; rel="sitemap"', false);
		}
	}

	// Serve a post or page as Markdown to agents that send "Accept: text/markdown".
	public static function markdown() {
		if (!self::wants_markdown() || !is_singular()) {
			return;
		}
		$post = get_queried_object();
		if (!$post || 'publish' !== get_post_status($post) || post_password_required($post)) {
			return;
		}
		$html = apply_filters('the_content', $post->post_content); // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- core filter.
		$html = preg_replace('#<(script|style|noscript|form|iframe)\b[^>]*>.*?</\1>#is', '', $html);
		$html = preg_replace_callback('#<h([1-6])\b[^>]*>(.*?)</h\1>#is', function ($m) {
			return "\n\n" . str_repeat('#', (int) $m[1]) . ' ' . trim(wp_strip_all_tags($m[2])) . "\n\n";
		}, $html);
		$html = preg_replace_callback('#<a\b[^>]*href=["\']([^"\']+)["\'][^>]*>(.*?)</a>#is', function ($m) {
			$label = trim(wp_strip_all_tags($m[2]));
			return '' === $label ? '' : '[' . $label . '](' . esc_url_raw($m[1]) . ')';
		}, $html);
		$html = preg_replace('#<li\b[^>]*>#i', "\n- ", $html);
		$html = preg_replace('#</?(p|div|ul|ol|br|tr|table|blockquote|section)\b[^>]*>#i', "\n", $html);
		$text = html_entity_decode(wp_strip_all_tags($html), ENT_QUOTES, 'UTF-8');
		$text = trim(preg_replace("/\n{3,}/", "\n\n", preg_replace('/[ \t]+/', ' ', $text)));
		$markdown = '# ' . get_the_title($post) . "\n\n" . $text . "\n";
		status_header(200);
		header('Content-Type: text/markdown; charset=utf-8');
		header('Vary: Accept', false);
		header('X-Markdown-Tokens: ' . (int) ceil(strlen($markdown) / 4));
		if ('' !== self::content_signal()) {
			header('Content-Signal: ' . self::content_signal());
		}
		echo $markdown; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- plain Markdown body, tags stripped above.
		exit;
	}

	public static function head() {
		if (!is_singular() && !is_front_page()) {
			return;
		}
		$id = get_queried_object_id();
		if (!$id) {
			return;
		}
		if ('' === self::seo_plugin()) {
			$description = get_post_meta($id, '_seofixkit_description', true);
			$canonical = get_post_meta($id, '_seofixkit_canonical', true);
			$og = array(
				'og:title' => get_post_meta($id, '_seofixkit_og_title', true),
				'og:description' => get_post_meta($id, '_seofixkit_og_description', true),
				'og:image' => get_post_meta($id, '_seofixkit_og_image', true),
			);
			if ('' !== $description) {
				echo '<meta name="description" content="' . esc_attr($description) . '" />' . "\n";
			}
			if ('' !== $canonical) {
				remove_action('wp_head', 'rel_canonical');
				echo '<link rel="canonical" href="' . esc_url($canonical) . '" />' . "\n";
			}
			foreach ($og as $property => $value) {
				if ('' !== $value) {
					if ('og:image' === $property) {
						echo '<meta property="' . esc_attr($property) . '" content="' . esc_url($value) . '" />' . "\n";
					} else {
						echo '<meta property="' . esc_attr($property) . '" content="' . esc_attr($value) . '" />' . "\n";
					}
				}
			}
		}
		$json = get_post_meta($id, '_seofixkit_json_ld', true);
		if ('' !== $json) {
			$decoded = json_decode($json, true);
			if (is_array($decoded)) {
				echo '<script type="application/ld+json">' . wp_json_encode($decoded, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP) . '</script>' . "\n"; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- JSON_HEX_TAG keeps the JSON from closing the script tag.
			}
		}
	}
}

SEOFixKit_Connector::boot();
`;

export const WORDPRESS_PLUGIN_README = `=== SEO Fix Kit Connector ===
Contributors: seofixkit
Tags: seo, audit, schema, meta description, ai search
Tested up to: 7.2
Stable tag: ${WORDPRESS_PLUGIN_VERSION}
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Check your SEO score for Google and AI search from wp-admin, then apply the fixes you approve and undo them in one click.

== Description ==

SEO Fix Kit checks your site in a real browser, the way Google and AI search tools see it, and drafts the fixes.

With this plugin you can:

* Check your home page from Tools > SEO Fix Kit and see its score and problems by severity.
* Approve a fix in SEO Fix Kit and have it written into WordPress: titles and meta descriptions, canonical URLs, social share title, description and image, structured data (JSON-LD) and image alt text.
* Undo any applied fix.
* Score a post as you write it: the "SEO Fix Kit content score" sidebar in the block editor compares your draft with the pages that rank for your search term and lists missing terms, sections and length, updating as you type. Needs an SEO Fix Kit API key, saved per editor.
* See which addresses return 404 and redirect them to the right page.
* Add site-wide Organization and WebSite structured data.
* Let AI assistants that use the WordPress MCP Adapter read and fix page SEO, list 404s and add redirects (WordPress 6.9 and later).

If Yoast SEO, Rank Math, SEOPress, All in One SEO or The SEO Framework is active, fixes are written into that plugin's own fields, so you keep editing them where you always have. Without one, this plugin prints the tags itself.

The page check and fix apply need no account. The live content score needs an SEO Fix Kit API key.

== External services ==

This plugin connects to SEO Fix Kit (https://seofixkit.com), a site audit service.

* Page check: only when an administrator presses "Check my home page" under Tools > SEO Fix Kit, the plugin sends your home page address to https://seofixkit.com/api/public-check. SEO Fix Kit loads that public page and returns a score and a list of problems. The result is stored in your WordPress options so you can see it later. No other data is sent, and nothing is sent before you press the button.
* Live content score: only after an editor saves their own API key in the block editor sidebar (or the site owner defines SEOFIXKIT_API_KEY in wp-config.php), the sidebar lists that site's saved briefs (search term and status) from SEO Fix Kit. When they press "Score this post" or pick a saved brief, the plugin sends the search term, your site's host name, and then the post title and content to https://seofixkit.com/v1/content-briefs about once a second while you type. SEO Fix Kit reads the pages ranking for that term and returns a score. Each key is stored in that editor's own user settings, not shared with other users, and never sent back to the browser.
* Applying fixes, redirects and site structured data: SEO Fix Kit calls this plugin's REST routes on your site, using a WordPress Application Password that you create and approve. You can revoke it at any time under Users > Profile > Application Passwords. The plugin itself makes no request for this.
* Search Console widget: only after you switch it on in SEO Fix Kit, the plugin asks https://seofixkit.com/api/wordpress/dashboard for this site's Google search totals and top searches and pages (at most every 6 hours, when someone opens the WordPress dashboard). It sends a key that SEO Fix Kit gave this site and nothing else.
* Google Analytics: only if you enter a measurement ID in SEO Fix Kit, the plugin adds Google's tag (https://www.googletagmanager.com/gtag/js) to your pages, which sends visit data to Google Analytics under Google's terms (https://marketingplatform.google.com/about/analytics/terms/us/) and privacy policy (https://policies.google.com/privacy). It is skipped when Site Kit, MonsterInsights or ExactMetrics is active.
* 404 log: the plugin keeps the path, hit count and referring page of up to 500 addresses that returned 404, in your WordPress options. It stores no visitor IP address or identity. SEO Fix Kit reads the log only through the REST routes above.

SEO Fix Kit terms: https://seofixkit.com/terms
SEO Fix Kit privacy policy: https://seofixkit.com/privacy

== Installation ==

1. Install and activate the plugin.
2. Go to Tools > SEO Fix Kit and press "Check my home page".
3. To apply fixes, open a report on seofixkit.com, choose WordPress under "Apply fixes", and follow the steps to connect with an Application Password.

== Frequently Asked Questions ==

= Does the plugin change my site on its own? =

No. A fix is only written after you approve it in SEO Fix Kit, and each one can be undone.

= Does it work with my SEO plugin? =

Yes. It writes into Yoast SEO, Rank Math, SEOPress, All in One SEO and The SEO Framework. With Slim SEO, Squirrly SEO or SmartCrawl it leaves the title, description, canonical, social and robots tags to that plugin and only adds structured data, so a page never gets two of a tag. Without an SEO plugin, it prints the tags itself.

= What does the page check send? =

Only your home page address, and only when you press the button. See External services above.

== Changelog ==

= 1.13.0 =
* New: WordPress offers updates to this plugin on the Plugins screen, so you get fixes like 1.12's without downloading the zip again.

= 1.12.0 =
* Fix: with The SEO Framework, fixes now go into its own fields. With Slim SEO, Squirrly SEO or SmartCrawl, the plugin no longer prints a second description, canonical or social tag next to theirs.

= 1.11.0 =
* New: the content score sidebar opens a brief you saved in SEO Fix Kit, with the owner's notes, word target and added sections, and scores against it.

= 1.10.1 =
* New: the content score sidebar checks image alt text: missing, too long, a file name, keyword stuffing, repeated on several images, and whether one mentions the search term.

= 1.10.0 =
* New: an optional dashboard widget with your Google Search Console clicks, impressions, click rate, position and top searches and pages for the last 28 days.
* New: optional Google Analytics 4 tag, added only when no other analytics plugin adds one.

= 1.9.0 =
* New: optional content signals (search, AI answers, AI training) approved in SEO Fix Kit are sent as a Content-Signal header and added to robots.txt.
* New: posts and pages point agents at their Markdown version with a Link header.

= 1.8.0 =
* New: serves your site's IndexNow key file once you approve it in SEO Fix Kit, so the fixes you apply are announced to Bing, Yandex, Seznam and Naver straight away.

= 1.7.0 =
* New: when you change a published page's address (its slug or parent), the old address redirects to the new one straight away. Turn this off in SEO Fix Kit if you manage redirects elsewhere.
* New: pages you trash or unpublish are listed with the broken addresses, so you can pick where to send their visitors before anyone hits a 404.

= 1.6.0 =
* New: a robots.txt you approve in SEO Fix Kit is served in place of the one WordPress or your SEO plugin builds. Changes that would block Google from the whole site are refused.
* New: optional crawl cleanup. Attachment pages redirect to the post they belong to, feeds are marked noindex and lose their extra head links, and comment reply links drop ?replytocom.

= 1.5.0 =
* New: approved noindex and nofollow settings are written into Yoast SEO, Rank Math, SEOPress or All in One SEO, or printed by the plugin itself.
* New: on WordPress 6.9 and later, AI assistants connected through the WordPress MCP Adapter can read and set page SEO fields, list 404s and add redirects, with the permissions of the signed-in user.

= 1.4.0 =
* New: live content score sidebar in the block editor.
* New: a log of addresses that return 404, and redirects you approve in SEO Fix Kit (301 or 302).
* New: site-wide Organization and WebSite structured data, approved in SEO Fix Kit and printed on every page.

= 1.3.0 =
* New: approved image alt text is written into the page content, or the media library for images outside it.

= 1.2.0 =
* New: AI agents that ask for Markdown get your posts and pages as Markdown, and the home page names your sitemap in a Link header.

= 1.1.0 =
* New: check your home page's score from Tools > SEO Fix Kit.
* Readme now describes the external service.

= 1.0.0 =
* First release: apply and undo approved SEO fixes.
`;

const WORDPRESS_ORG_REMOVALS = [
  [" * Update URI: https://seofixkit.com/\n", ""],
  ["\t\tadd_filter('update_plugins_seofixkit.com', array(__CLASS__, 'update_check'), 10, 3);\n", ""],
  ["\t\tadd_filter('pre_set_site_transient_update_plugins', array(__CLASS__, 'update_transient'));\n", ""],
  ["\tconst UPDATE_INFO = 'seofixkit_update_info';\n", ""],
  [/\tprivate static function update_info\(\) \{[\s\S]*?\n(?=\tpublic static function action_links)/, ""]
];

/** @param {{ wordpressOrg?: boolean }} [options] `wordpressOrg: true` builds the WordPress.org upload. The directory
 * serves updates itself and rejects a plugin that updates from another host, so that build drops the Update URI
 * header, both update filters and their handlers.
 * @returns {string} the plugin's PHP
 */
export function wordpressPluginPhp({ wordpressOrg = false } = {}) {
  if (!wordpressOrg) return WORDPRESS_PLUGIN_PHP;
  return WORDPRESS_ORG_REMOVALS.reduce((php, [find, replace]) => {
    const next = php.replace(find, replace);
    if (next === php) throw new Error(`WordPress.org build: ${String(find).slice(0, 60)} not found in the plugin`);
    return next;
  }, WORDPRESS_PLUGIN_PHP);
}

/** @param {{ wordpressOrg?: boolean }} [options]
 * @returns {{ path: string, content: string }[]} every file in the plugin zip, under its folder
 */
export function wordpressPluginFiles({ wordpressOrg = false } = {}) {
  const folder = WORDPRESS_PLUGIN_SLUG;
  return [
    { path: `${folder}/${folder}.php`, content: wordpressPluginPhp({ wordpressOrg }) },
    { path: `${folder}/readme.txt`, content: WORDPRESS_PLUGIN_README },
    { path: `${folder}/uninstall.php`, content: WORDPRESS_PLUGIN_UNINSTALL_PHP }
  ];
}
