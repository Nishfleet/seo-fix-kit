import { zipFiles } from "../zip.js";
import { WORDPRESS_PLUGIN_UNINSTALL_PHP } from "./wordpress-uninstall.js";

export const WORDPRESS_PLUGIN_VERSION = "1.16.0";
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
		add_action('admin_enqueue_scripts', array(__CLASS__, 'admin_assets'));
		add_filter('plugin_action_links_' . plugin_basename(__FILE__), array(__CLASS__, 'action_links'));
		add_filter('update_plugins_seofixkit.com', array(__CLASS__, 'update_check'), 10, 3);
		add_filter('pre_set_site_transient_update_plugins', array(__CLASS__, 'update_transient'));
		add_filter('upgrader_pre_download', array(__CLASS__, 'update_download'), 10, 4);
		add_action('wp_head', array(__CLASS__, 'head'), 1);
		add_action('send_headers', array(__CLASS__, 'agent_headers'));
		add_action('template_redirect', array(__CLASS__, 'markdown'), 0);
		add_action('wp_head', array(__CLASS__, 'site_schema'), 2);
		add_action('template_redirect', array(__CLASS__, 'redirects'), 1);
		add_filter('wp_robots', array(__CLASS__, 'robots_directives'));
		add_filter('robots_txt', array(__CLASS__, 'robots_txt'), PHP_INT_MAX, 2);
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
		// Internal links are saved through the post routes of WordPress itself, so the check is added there.
		foreach (get_post_types(array('show_in_rest' => true)) as $type) {
			add_filter('rest_pre_insert_' . $type, array(__CLASS__, 'guard_content'), 10, 2);
		}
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
			return new WP_Error('seofixkit_bad_key', __('That doesn\'t look like an SEO Fix Kit API key. Keys start with sfk_.', 'seo-fix-kit-connector'), array('status' => 400));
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

	private static function unreachable_message($error) {
		error_log('SEO Fix Kit: ' . $error->get_error_message()); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		return __('SEO Fix Kit didn\'t answer. Try again in a minute.', 'seo-fix-kit-connector');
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
			return new WP_Error('seofixkit_unreachable', self::unreachable_message($response), array('status' => 502));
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
	var num = function (n) { return Number(n || 0).toLocaleString(); };
	var muted = { color: '#757575', margin: '0 0 12px' };
	function Panel() {
		var s = useState(''), keyword = s[0], setKeyword = s[1];
		var b = useState(null), brief = b[0], setBrief = b[1];
		var r = useState(null), score = r[0], setScore = r[1];
		var e = useState(''), error = e[0], setError = e[1];
		var l = useState(false), busy = l[0], setBusy = l[1];
		var sc = useState(false), scoring = sc[0], setScoring = sc[1];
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
				.catch(function (err) { setError(err.message || 'That brief could not be opened. Try again.'); })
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
			setScoring(true);
			var timer = setTimeout(function () {
				wp.apiFetch({ path: '/seofixkit/v1/editor/score', method: 'POST', data: { brief: brief.id, title: post.title, html: post.html } })
					.then(function (res) { setScore(res.score); setError(''); })
					.catch(function (err) { setError(err.message || 'Scoring didn\'t finish. Try again.'); })
					.then(function () { setScoring(false); });
			}, 800);
			return function () { clearTimeout(timer); };
		}, [brief, post.title, post.html]);
		function start() {
			setBusy(true);
			setError('');
			wp.apiFetch({ path: '/seofixkit/v1/editor/brief', method: 'POST', data: { keyword: keyword } })
				.then(function (res) { setBrief(res.brief); setError(''); })
				.catch(function (err) { setError(err.message || 'That didn\'t work. Try again.'); })
				.then(function () { setBusy(false); });
		}
		function saveKey(value) {
			setBusy(true);
			wp.apiFetch({ path: '/seofixkit/v1/editor/key', method: 'POST', data: { key: value } })
				.then(function (res) { setHasKey(res.hasKey); setApiKey(''); setError(''); if (!res.hasKey) { setBrief(null); setScore(null); } })
				.catch(function (err) { setError(err.message || 'That key wasn\'t saved. Try again.'); })
				.then(function () { setBusy(false); });
		}
		var notice = error ? el('div', { key: 'e', role: 'alert', style: { margin: '0 0 12px' } }, el(C.Notice, { status: 'error', isDismissible: false }, error)) : null;
		var sidebar = function (panels) {
			return el(Sidebar, { name: 'seofixkit-content-score', title: 'SEO Fix Kit content score', icon: 'chart-bar' }, panels);
		};
		if (!hasKey) {
			return sidebar(el(C.PanelBody, null, [
				el('p', { key: 'p' }, 'Score this post against the pages that rank for your search term. Start with your API key from Developers in your SEO Fix Kit account.'),
				el(C.TextControl, { key: 'i', label: 'API key', type: 'password', value: apiKey, onChange: setApiKey, help: 'Saved for your WordPress user only. It never comes back to the browser.' }),
				notice,
				el(C.Button, { key: 's', variant: 'primary', isBusy: busy, disabled: busy || !apiKey, onClick: function () { saveKey(apiKey); } }, 'Save key'),
				el('p', { key: 'g', style: { marginTop: '12px' } }, el(C.ExternalLink, { href: 'https://seofixkit.com/beta/developers' }, 'Get an API key'))
			]));
		}
		var panels = [];
		var search = [
			el(C.TextControl, { key: 'k', label: 'Search term', value: keyword, onChange: setKeyword, placeholder: 'trail running shoes' }),
			el(C.Button, { key: 'b', variant: brief ? 'secondary' : 'primary', isBusy: busy, disabled: busy || !keyword, onClick: start }, brief ? 'Switch to this search term' : 'Score this post')
		];
		if (saved.length) {
			search.push(el('div', { key: 'svw', style: { marginTop: '16px' } }, el(C.SelectControl, {
				label: 'Or use a saved brief',
				value: brief && saved.some(function (x) { return x.id === brief.id; }) ? brief.id : '',
				options: [{ label: 'Choose a brief', value: '' }].concat(saved.map(function (x) { return { label: x.keyword + ' (' + x.status + ')', value: x.id }; })),
				onChange: open
			})));
		}
		if (score && score.status === 'ready') {
			var result = [
				el('p', { key: 's', style: { fontSize: '32px', fontWeight: 600, lineHeight: 1.1, margin: '0 0 4px' } }, score.score, el('span', { style: { fontSize: '13px', fontWeight: 400, color: '#757575' } }, ' out of 100')),
				el('p', { key: 'w', style: muted }, num(score.page.wordCount) + ' words, the top results average ' + num(score.benchmark.wordCount) + '. ' + score.missingCount + (score.missingCount === 1 ? ' term' : ' terms') + ' missing.' + (score.factCoverage ? ' ' + score.factCoverage.covered + ' of ' + score.factCoverage.total + ' key facts covered.' : '')),
				scoring ? el('p', { key: 'sc', style: muted }, el(C.Spinner), 'Updating…') : null
			];
			if (score.actions && score.actions.length) {
				result.push(el('p', { key: 'ah', style: { fontWeight: 600, margin: '16px 0 4px' } }, 'What to do next'));
				result.push(el('ol', { key: 'a', style: { margin: '0 0 0 18px' } }, score.actions.slice(0, 5).map(function (a) { return el('li', { key: a }, a); })));
			}
			panels.push(el(C.PanelBody, { key: 'score', title: 'Score' }, result));
		} else if (brief && scoring) {
			panels.push(el(C.PanelBody, { key: 'score', title: 'Score' }, el('p', { style: muted }, el(C.Spinner), 'Scoring this post against the top results…')));
		}
		panels.push(el(C.PanelBody, { key: 'term', title: 'Search term', initialOpen: !brief }, [notice].concat(search)));
		if (brief) {
			var briefParts = [];
			if (brief.notes) briefParts.push(el('div', { key: 'n', style: { borderLeft: '3px solid #0b6b4b', padding: '4px 12px', margin: '0 0 12px', whiteSpace: 'pre-wrap' } }, brief.notes));
			var target = brief.plan && brief.plan.targetWords;
			if (target) briefParts.push(el('p', { key: 'tw' }, 'Aim for about ' + num(target) + ' words.'));
			var added = [];
			((brief.plan && brief.plan.outline) || []).forEach(function (item) {
				if (!item.yours) return;
				if (item.h2 === 'Questions to answer') added = added.concat(item.h3 || []);
				else added.push(item.h2);
			});
			if (added.length) {
				briefParts.push(el('p', { key: 'adh', style: { fontWeight: 600, margin: '0 0 4px' } }, 'Headings from the brief'));
				briefParts.push(el('ul', { key: 'ad', style: { listStyle: 'disc', margin: '0 0 0 18px' } }, added.map(function (h) { return el('li', { key: h }, h); })));
			}
			if (briefParts.length) panels.push(el(C.PanelBody, { key: 'brief', title: 'Brief: ' + brief.keyword, initialOpen: false }, briefParts));
		}
		if (score && score.status === 'ready') {
			var details = [];
			var img = score.images;
			if (img && img.images) {
				var notes = [];
				if (img.missing) notes.push(img.missing + ' of ' + img.images + (img.missing === 1 ? ' images has' : ' images have') + ' no alt text.');
				if (img.tooLong.length) notes.push(img.tooLong.length + (img.tooLong.length === 1 ? ' alt text runs' : ' alt texts run') + ' past 100 characters.');
				if (img.fileNames.length) notes.push('Alt text that is a file name: ' + img.fileNames.join(', ') + '.');
				if (img.stuffed.length) notes.push('Alt text that stuffs keywords: ' + img.stuffed.join(', ') + '.');
				if (img.duplicates.length) notes.push('The same alt text on more than one image: ' + img.duplicates.join(', ') + '.');
				if (img.keywordInAlt === false) notes.push('No image alt text mentions the search term.');
				details.push(el('p', { key: 'img' }, notes.length ? notes.join(' ') : 'Every image has good alt text.'));
			}
			if (score.inclusiveLanguage && score.inclusiveLanguage.length) details.push(el('p', { key: 'i' }, 'Wording to review: ' + score.inclusiveLanguage.slice(0, 5).map(function (w) { return w.phrase + ' (try ' + w.instead + ')'; }).join(', ')));
			if (details.length) panels.push(el(C.PanelBody, { key: 'checks', title: 'Images and wording', initialOpen: false }, details));
			panels.push(el(C.PanelBody, { key: 'terms', title: 'Terms the top results use', initialOpen: false }, [
				el('p', { key: 'th', style: muted }, 'How often you use each term, and how often the top results do.'),
				el('table', { key: 't', style: { width: '100%', borderCollapse: 'collapse' } }, el('tbody', null, score.terms.slice(0, 25).map(function (t) {
					var done = t.status === 'covered';
					return el('tr', { key: t.term, style: { borderTop: '1px solid #f0f0f0' } }, [
						el('td', { key: 'n', style: { padding: '6px 0', color: done ? '#757575' : '#1e1e1e' } }, t.term),
						el('td', { key: 'v', style: { padding: '6px 0', textAlign: 'right', color: '#757575', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } }, t.yours + ' of ' + t.typical)
					]);
				})))
			]));
		}
		panels.push(el(C.PanelBody, { key: 'key', title: 'API key', initialOpen: false }, [
			el('p', { key: 'p', style: muted }, 'Your key is saved for your WordPress user.'),
			el(C.Button, { key: 'r', variant: 'secondary', isDestructive: true, disabled: busy, onClick: function () { saveKey(''); } }, 'Remove key')
		]));
		return sidebar(panels);
	}
	wp.plugins.registerPlugin('seofixkit-content-score', { render: Panel });
})(window.wp);
JS;
	}

	// A value as JSON carries it to SEO Fix Kit, so what it sends back compares equal.
	private static function as_sent($value) {
		$sent = json_decode((string) wp_json_encode(array($value)), true);
		return isset($sent[0]) ? $sent[0] : null;
	}

	private static function changed() {
		return new WP_Error('seofixkit_changed', __('This was changed in WordPress after SEO Fix Kit last read it, so nothing was saved. Check what is there now, then try again.', 'seo-fix-kit-connector'), array('status' => 409));
	}

	// Drops this request's cached copies, so a check reads what is stored now.
	private static function fresh_options($names) {
		foreach (array_merge($names, array('alloptions', 'notoptions')) as $name) {
			wp_cache_delete($name, 'options');
		}
	}

	// SEO Fix Kit sends the hash of the content it changed. If the post holds something else now, saving would undo that edit.
	public static function guard_content($prepared, $request) {
		$expected = $request['seofixkit_content_sha256'];
		if (is_wp_error($prepared) || !is_string($expected) || empty($prepared->ID)) {
			return $prepared;
		}
		clean_post_cache((int) $prepared->ID);
		$content = (string) self::as_sent((string) get_post_field('post_content', (int) $prepared->ID, 'raw'));
		return hash_equals(hash('sha256', $content), $expected) ? $prepared : self::changed();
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
		if (is_array($params) && isset($params['expected']) && is_array($params['expected'])) {
			self::fresh_options(array(self::ROBOTS_TXT, self::INDEXNOW_KEY, self::CONTENT_SIGNAL, self::CRAWL_CLEANUP));
			$now = self::site_settings_get();
			foreach (array('robotsTxt', 'indexNowKey', 'contentSignal', 'crawlCleanup') as $name) {
				if (array_key_exists($name, $params) && array_key_exists($name, $params['expected']) && self::as_sent($now[$name]) !== $params['expected'][$name]) {
					return self::changed();
				}
			}
		}
		if (is_array($params) && array_key_exists('robotsTxt', $params)) {
			$text = is_string($params['robotsTxt']) ? str_replace(array("\r\n", "\r"), "\n", $params['robotsTxt']) : '';
			// Characters, not bytes, so a long non-English file is not cut in the middle of one.
			$text = mb_substr(wp_strip_all_tags($text), 0, 32000, 'UTF-8');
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

	// Serves the approved robots.txt in place of the one WordPress or an SEO plugin builds. Hooked last: All in One
	// SEO rebuilds the file at priority 10000 and drops lines it doesn't know, the content signal among them.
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

	// The change against the 28 days before, in grey; red only when it got worse. Position moves in places, and the
	// click rate in percentage points, the way Search Console compares it, never as a percent of a percent.
	private static function change_label($now, $before, $kind = 'percent') {
		if (!is_numeric($now) || !is_numeric($before)) {
			return '';
		}
		if ('points' === $kind) {
			$points = ((float) $now - (float) $before) * 100;
			if (abs($points) < 0.05) {
				return '<span class="seofixkit-change">' . esc_html__('No change', 'seo-fix-kit-connector') . '</span>';
			}
			$text = sprintf(
				/* translators: %s: change in click rate in percentage points, with its sign, such as +0.3 */
				__('%s pts', 'seo-fix-kit-connector'),
				($points > 0 ? '+' : '-') . number_format_i18n(abs($points), 1)
			);
			return '<span class="seofixkit-change' . ($points < 0 ? ' worse' : '') . '">' . esc_html($text) . '</span>';
		}
		if (0.0 === (float) $before) {
			return '';
		}
		if ('position' === $kind) {
			$places = (float) $before - (float) $now;
			if (abs($places) < 0.05) {
				return '<span class="seofixkit-change">' . esc_html__('No change', 'seo-fix-kit-connector') . '</span>';
			}
			$text = $places > 0
				/* translators: %s: number of places a page moved up in Google */
				? sprintf(__('Up %s places', 'seo-fix-kit-connector'), number_format_i18n(abs($places), 1))
				/* translators: %s: number of places a page moved down in Google */
				: sprintf(__('Down %s places', 'seo-fix-kit-connector'), number_format_i18n(abs($places), 1));
			return '<span class="seofixkit-change' . ($places < 0 ? ' worse' : '') . '">' . esc_html($text) . '</span>';
		}
		$change = ((float) $now - (float) $before) / (float) $before * 100;
		return '<span class="seofixkit-change' . ($change < -0.5 ? ' worse' : '') . '">' . esc_html(($change > 0 ? '+' : '') . number_format_i18n($change, 0) . '%') . '</span>';
	}

	public static function dashboard_widget() {
		$data = self::dashboard_data();
		if (isset($data['error'])) {
			echo '<p>' . esc_html($data['error']) . '</p>';
			echo '<p class="seofixkit-caption">' . esc_html__('This box tries again each time the dashboard opens.', 'seo-fix-kit-connector') . '</p>';
			return;
		}
		$now = isset($data['current']) && is_array($data['current']) ? $data['current'] : array();
		$before = isset($data['previous']) && is_array($data['previous']) ? $data['previous'] : array();
		if ((float) ($now['impressions'] ?? 0) <= 0) {
			echo '<p><strong>' . esc_html__('No Search Console data yet', 'seo-fix-kit-connector') . '</strong></p>';
			echo '<p class="seofixkit-caption">' . esc_html__('Google can take a few days to report a new site. This box fills in once it does.', 'seo-fix-kit-connector') . '</p>';
			self::dashboard_link($data);
			return;
		}
		$cells = array(
			array(__('Clicks', 'seo-fix-kit-connector'), number_format_i18n((float) ($now['clicks'] ?? 0)), self::change_label($now['clicks'] ?? null, $before['clicks'] ?? null)),
			array(__('Impressions', 'seo-fix-kit-connector'), number_format_i18n((float) ($now['impressions'] ?? 0)), self::change_label($now['impressions'] ?? null, $before['impressions'] ?? null)),
			array(__('Click rate', 'seo-fix-kit-connector'), number_format_i18n((float) ($now['ctr'] ?? 0) * 100, 1) . '%', self::change_label($now['ctr'] ?? null, $before['ctr'] ?? null, 'points')),
			array(__('Average position', 'seo-fix-kit-connector'), number_format_i18n((float) ($now['position'] ?? 0), 1), self::change_label($now['position'] ?? null, $before['position'] ?? null, 'position')),
		);
		echo '<p class="seofixkit-caption">' . esc_html__('Changes compare with the 28 days before.', 'seo-fix-kit-connector') . '</p>';
		echo '<div class="seofixkit-figures">';
		foreach ($cells as $cell) {
			echo '<div><div class="seofixkit-figure-label">' . esc_html($cell[0]) . '</div><div class="seofixkit-figure-value">' . esc_html($cell[1]) . '</div>' . wp_kses($cell[2], array('span' => array('class' => array()))) . '</div>';
		}
		echo '</div>';
		foreach (array('queries' => __('Top searches', 'seo-fix-kit-connector'), 'pages' => __('Top pages', 'seo-fix-kit-connector')) as $key => $label) {
			$rows = isset($data[$key]) && is_array($data[$key]) ? array_slice($data[$key], 0, 5) : array();
			if (!$rows) {
				continue;
			}
			echo '<table><caption>' . esc_html($label) . '</caption><tbody>';
			foreach ($rows as $row) {
				$name = isset($row['key']) ? (string) $row['key'] : '';
				if ('pages' === $key) {
					$name = (string) wp_parse_url($name, PHP_URL_PATH);
					$name = '' === $name || '/' === $name ? __('Home page', 'seo-fix-kit-connector') : $name;
				}
				echo '<tr><td>' . esc_html($name) . '</td><td class="num">' . esc_html(sprintf(
					/* translators: %s: number of clicks */
					_n('%s click', '%s clicks', (int) ($row['clicks'] ?? 0), 'seo-fix-kit-connector'),
					number_format_i18n((float) ($row['clicks'] ?? 0))
				)) . '</td></tr>';
			}
			echo '</tbody></table>';
		}
		self::dashboard_link($data);
	}

	private static function dashboard_link($data) {
		if (!empty($data['reportUrl'])) {
			echo '<p class="seofixkit-foot"><a href="' . esc_url($data['reportUrl']) . '" target="_blank" rel="noopener">' . esc_html__('Open in SEO Fix Kit', 'seo-fix-kit-connector') . ' <span aria-hidden="true">&rarr;</span></a></p>';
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
		// Not sanitize_text_field: it removes %xx, so a non-English address would never match its redirect.
		$uri = isset($_SERVER['REQUEST_URI']) ? esc_url_raw(wp_unslash($_SERVER['REQUEST_URI'])) : '/';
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
		// A browser may send %C3 where the saved path has %c3, or the other way round.
		$escapes = '/%[0-9a-f]{2}/i';
		foreach (array($path, preg_replace_callback($escapes, function ($m) {
			return strtoupper($m[0]);
		}, $path), preg_replace_callback($escapes, function ($m) {
			return strtolower($m[0]);
		}, $path)) as $from) {
			if (is_array($map) && isset($map[$from]['to'])) {
				$code = 302 === (int) $map[$from]['code'] ? 302 : 301;
				wp_safe_redirect($map[$from]['to'], $code, 'SEO Fix Kit');
				exit;
			}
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
		self::fresh_options(array(self::REDIRECTS));
		$now = get_option(self::REDIRECTS, array());
		// Every rule is checked before any is changed. "expect" is where the path led when it was read, or null.
		foreach (array_slice((array) $request['redirects'], 0, 200) as $rule) {
			if (!is_array($rule) || !array_key_exists('expect', $rule)) {
				continue;
			}
			$from = self::clean_path(isset($rule['from']) ? $rule['from'] : '');
			$to = isset($now[$from]['to']) ? (string) $now[$from]['to'] : null;
			if (self::as_sent($to) !== $rule['expect']) {
				return self::changed();
			}
		}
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
			$old = isset($map[$from]) && is_array($map[$from]) ? $map[$from] : array();
			$code = isset($rule['code']) ? (int) $rule['code'] : (int) (isset($old['code']) ? $old['code'] : 301);
			$map[$from] = array_merge($old, array('to' => $to, 'code' => 302 === $code ? 302 : 301));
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
		if (isset($request['expected'])) {
			self::fresh_options(array(self::SITE_SCHEMA));
			if (self::as_sent((string) get_option(self::SITE_SCHEMA, '')) !== (string) $request['expected']) {
				return self::changed();
			}
		}
		$value = trim((string) $request['jsonLd']);
		if ('' === $value) {
			delete_option(self::SITE_SCHEMA);
			return self::site_schema_get();
		}
		$decoded = json_decode($value);
		if (!is_array($decoded) && !is_object($decoded)) {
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
			return array_intersect(array('index', 'noindex', 'nofollow'), $robots) ? self::robots_text(in_array('noindex', $robots, true), in_array('nofollow', $robots, true)) : '';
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
			// noarchive, nosnippet and the like are the owner's own settings and stay.
			$kept = array_values(array_diff(array_filter((array) get_post_meta($id, 'rank_math_robots', true)), array('index', 'noindex', 'follow', 'nofollow')));
			if (!$clear) {
				$kept = array_merge(array($noindex ? 'noindex' : 'index'), $nofollow ? array('nofollow') : array(), $kept);
			}
			if ($kept) {
				update_post_meta($id, 'rank_math_robots', $kept);
			} else {
				delete_post_meta($id, 'rank_math_robots');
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

	// Finds an image in post content by its address and, when $write is true, sets its alt text (null removes it).
	// Copies of the image whose alt differs from the first one's keep theirs, so Undo can't overwrite them.
	private static function content_alt($content, $src, $write = false, $alt = null) {
		$result = array('found' => false, 'alt' => null, 'html' => $content);
		if (!class_exists('WP_HTML_Tag_Processor')) {
			return $result;
		}
		$tags = new WP_HTML_Tag_Processor($content);
		$drop = 'seofixkit-drop-alt-' . md5($content);
		while ($tags->next_tag('img')) {
			$tag_src = (string) $tags->get_attribute('src');
			if ('' === $tag_src || !self::same_image($tag_src, $src)) {
				continue;
			}
			$current = $tags->get_attribute('alt');
			$current = is_string($current) ? $current : null;
			if (!$result['found']) {
				$result['alt'] = $current;
			}
			$result['found'] = true;
			if (!$write) {
				break;
			}
			if ($current !== $result['alt']) {
				continue;
			}
			if (null !== $alt) {
				$tags->set_attribute('alt', $alt);
			} elseif (null !== $current) {
				$tags->set_attribute('alt', $drop);
			}
		}
		$result['html'] = $tags->get_updated_html();
		if ($write && null === $alt) {
			// remove_attribute() leaves the space before the attribute behind, so Undo would not give back the same bytes.
			// The space stays only where taking it would join an unquoted value to "/>".
			$gone = 'alt="' . $drop . '"';
			$result['html'] = preg_replace('#\s' . $gone . '(?!/)|(?<=["\'gG])\s' . $gone . '(?=/)|' . $gone . '#', '', $result['html']);
		}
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
			$hit = self::content_alt($updated, $src, true, $alt);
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
			if (null === $alt) {
				delete_post_meta($attachment, '_wp_attachment_image_alt');
			} else {
				self::store_meta($attachment, '_wp_attachment_image_alt', $alt);
			}
		}
		return true;
	}

	private static function clean($field, $value) {
		if (null === $value || '' === $value) {
			return '';
		}
		$value = (string) $value;
		if ('canonical' === $field || 'og:image' === $field) {
			return preg_match('#^(https?://|/)[^\x00-\x1f<>"]*$#i', $value) ? $value : esc_url_raw($value, array('http', 'https'));
		}
		if ('jsonLd' === $field) {
			$decoded = json_decode($value);
			if (!is_array($decoded) && !is_object($decoded)) {
				return null;
			}
			return wp_json_encode($decoded, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP);
		}
		if (self::is_plain_text($value)) {
			return $value;
		}
		if ('description' === $field || 'og:description' === $field) {
			return sanitize_textarea_field($value);
		}
		return sanitize_text_field($value);
	}

	// Text with no tag or control character is kept exactly: sanitize_text_field would remove "%da" from "%%date%%",
	// and Undo has to put back what the page had.
	private static function is_plain_text($value) {
		return !preg_match('#<[a-zA-Z/!?]|[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]#', $value) && wp_check_invalid_utf8($value) === $value;
	}

	// True when a field about to be written no longer holds what SEO Fix Kit read.
	private static function fields_changed($id, $fields, $expected) {
		clean_post_cache($id);
		$now = self::get_fields($id);
		foreach ($fields as $field => $value) {
			if (!array_key_exists($field, $expected)) {
				continue;
			}
			if (0 === strpos((string) $field, 'alt:')) {
				$hit = self::get_alts($id, array(substr((string) $field, 4)));
				$current = $hit ? $hit[0]['alt'] : null;
			} else {
				$current = isset($now[$field]) ? $now[$field] : null;
			}
			if (self::as_sent($current) !== $expected[$field]) {
				return true;
			}
		}
		return false;
	}

	// Stores exactly this value. SEO plugins add sanitizers to their meta keys that drop "%41", turn "<" into "&lt;" and
	// rewrite escapes in addresses, so the page would not get what the preview showed, or its own value back on Undo.
	private static function store_meta($id, $key, $value) {
		$keep = function () use ($value) {
			return $value;
		};
		$hooks = array('sanitize_post_meta_' . $key, 'sanitize_post_meta_' . $key . '_for_' . get_post_type($id));
		foreach ($hooks as $hook) {
			add_filter($hook, $keep, PHP_INT_MAX);
		}
		update_post_meta($id, $key, wp_slash($value));
		foreach ($hooks as $hook) {
			remove_filter($hook, $keep, PHP_INT_MAX);
		}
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
				$alts[substr((string) $field, 4)] = null === $value || self::is_plain_text((string) $value) ? $value : sanitize_text_field((string) $value);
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
		if (isset($request['expected']) && self::fields_changed($id, $fields, (array) $request['expected'])) {
			return self::changed();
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
				self::store_meta($id, $keys[$field], $value);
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
			$info = self::fetch_update_info();
			set_site_transient(self::UPDATE_INFO, $info, 12 * HOUR_IN_SECONDS);
		}
		return is_array($info) ? $info : array();
	}

	private static function fetch_update_info() {
		$response = wp_remote_get(self::SERVICE . '/downloads/seo-fix-kit-connector.json', array('timeout' => 5));
		if (is_wp_error($response) || 200 !== (int) wp_remote_retrieve_response_code($response)) {
			return array();
		}
		$data = json_decode(wp_remote_retrieve_body($response), true);
		if (!is_array($data) || empty($data['version']) || !is_string($data['version']) || empty($data['package']) || 0 !== strpos((string) $data['package'], self::SERVICE . '/')) {
			return array();
		}
		return array(
			'version' => sanitize_text_field($data['version']),
			'package' => esc_url_raw($data['package']),
			'sha256' => isset($data['sha256']) && is_string($data['sha256']) && preg_match('/^[a-f0-9]{64}$/', $data['sha256']) ? $data['sha256'] : '',
			'tested' => isset($data['tested']) ? sanitize_text_field((string) $data['tested']) : '',
			'requires_php' => isset($data['requires_php']) ? sanitize_text_field((string) $data['requires_php']) : '',
		);
	}

	// Installs an update of this plugin only when the zip matches the sha256 that seofixkit.com publishes for it,
	// read again at download time so that a release between the update check and the click still matches.
	public static function update_download($reply, $package, $upgrader = null, $hook_extra = array()) {
		$ours = (is_array($hook_extra) && isset($hook_extra['plugin']) && plugin_basename(__FILE__) === $hook_extra['plugin'])
			|| 0 === strpos((string) $package, self::SERVICE . '/downloads/seo-fix-kit-connector');
		if (false !== $reply || !$ours) {
			return $reply;
		}
		$info = self::fetch_update_info();
		set_site_transient(self::UPDATE_INFO, $info, 12 * HOUR_IN_SECONDS);
		if (empty($info['sha256']) || empty($info['package']) || $info['package'] !== $package) {
			return new WP_Error('seofixkit_update_unverified', __('SEO Fix Kit could not confirm this update, so it was not installed. Try again later.', 'seo-fix-kit-connector'));
		}
		if (is_object($upgrader) && isset($upgrader->skin) && is_object($upgrader->skin)) {
			$upgrader->skin->feedback('downloading_package', $package);
		}
		if (!function_exists('download_url')) {
			require_once ABSPATH . 'wp-admin/includes/file.php';
		}
		$file = download_url($package, 300);
		if (is_wp_error($file)) {
			return $file;
		}
		$hash = hash_file('sha256', $file);
		if (!is_string($hash) || !hash_equals($info['sha256'], $hash)) {
			wp_delete_file($file);
			return new WP_Error('seofixkit_update_mismatch', __('The downloaded update did not match the checksum SEO Fix Kit published for it, so it was not installed.', 'seo-fix-kit-connector'));
		}
		return $file;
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
			$result = array('error' => self::unreachable_message($response));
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
			__('%s problem', 'seo-fix-kit-connector'),
			$area
		);
	}

	// Styles and the busy state for the Tools page and the dashboard widget, on those two screens only.
	public static function admin_assets($hook) {
		if ('tools_page_' . self::PAGE !== $hook && 'index.php' !== $hook) {
			return;
		}
		wp_register_style('seofixkit-admin', false, array(), self::VERSION_TAG);
		wp_enqueue_style('seofixkit-admin');
		wp_add_inline_style('seofixkit-admin', '
.seofixkit .card{max-width:760px;padding:20px 24px;margin-top:16px;box-sizing:border-box}
.seofixkit .card h2{margin:0 0 8px;font-size:16px}
.seofixkit .seofixkit-score{font-size:32px;line-height:1.1;font-weight:600;margin:4px 0 6px;font-variant-numeric:tabular-nums}
.seofixkit .seofixkit-score span{font-size:14px;font-weight:400;color:#646970}
.seofixkit .seofixkit-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;margin-top:16px}
.seofixkit .seofixkit-actions .spinner{float:none;margin:0}
.seofixkit .seofixkit-actions .spinner:not(.is-active){display:none}
.seofixkit .seofixkit-findings{margin-top:12px}
.seofixkit .seofixkit-more{margin:8px 0 0}
.seofixkit .seofixkit-findings td,.seofixkit .seofixkit-findings th{padding:8px 10px}
.seofixkit .seofixkit-findings th:first-child,.seofixkit .seofixkit-findings td:first-child{width:96px}
.seofixkit-sev{display:inline-block;font-size:12px;line-height:20px;padding:0 8px;border-radius:10px;background:#f0f0f1;color:#3c434a;font-weight:500}
.seofixkit-sev-critical{background:#fcf0f1;color:#8a2424}
.seofixkit-sev-warning{background:#fcf9e8;color:#6e4d00}
#seofixkit_search .seofixkit-figures{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 12px;margin:4px 0 16px}
#seofixkit_search .seofixkit-figure-label{color:#646970;font-size:12px}
#seofixkit_search .seofixkit-figure-value{font-size:20px;font-weight:600;line-height:1.3;font-variant-numeric:tabular-nums}
#seofixkit_search .seofixkit-change{font-size:12px;color:#646970;font-variant-numeric:tabular-nums}
#seofixkit_search .seofixkit-change.worse{color:#b32d2e}
#seofixkit_search .seofixkit-caption{color:#646970;margin:0 0 4px}
#seofixkit_search table{width:100%;border-collapse:collapse;margin:0 0 16px}
#seofixkit_search caption{text-align:left;font-weight:600;padding:0 0 6px;font-size:13px}
#seofixkit_search td{padding:6px 0;border-top:1px solid #f0f0f1;vertical-align:top;word-break:break-word}
#seofixkit_search td.num{text-align:right;color:#646970;white-space:nowrap;padding-left:12px;font-variant-numeric:tabular-nums}
#seofixkit_search .seofixkit-foot{margin:0;padding-top:12px;border-top:1px solid #f0f0f1}
');
		if ('index.php' === $hook) {
			return;
		}
		wp_register_script('seofixkit-admin', false, array(), self::VERSION_TAG, true);
		wp_enqueue_script('seofixkit-admin');
		wp_add_inline_script('seofixkit-admin', "document.addEventListener('submit', function (event) {
	var form = event.target.closest('.seofixkit-check');
	if (!form) return;
	var button = form.querySelector('[type=submit]');
	button.disabled = true;
	button.value = " . wp_json_encode(__('Checking…', 'seo-fix-kit-connector')) . ";
	form.querySelector('.spinner').classList.add('is-active');
	form.querySelector('.seofixkit-wait').textContent = " . wp_json_encode(__('Loading your home page in a real browser. This takes up to a minute.', 'seo-fix-kit-connector')) . ";
});");
	}

	private static function check_form($label) {
		echo '<form class="seofixkit-check" method="post" action="' . esc_url(admin_url('admin-post.php')) . '">';
		echo '<input type="hidden" name="action" value="seofixkit_check" />';
		wp_nonce_field('seofixkit_check');
		echo '<div class="seofixkit-actions">';
		submit_button($label, 'primary', 'submit', false);
		echo '<span class="spinner" aria-hidden="true"></span><span class="description seofixkit-wait" role="status">' . esc_html__('Takes up to a minute.', 'seo-fix-kit-connector') . '</span>';
		echo '</div></form>';
	}

	public static function render_page() {
		if (!current_user_can('manage_options')) {
			return;
		}
		$result = get_option(self::RESULT);
		$audit = add_query_arg(array('url' => home_url('/'), 'ref' => 'wordpress'), self::SERVICE . '/');
		$privacy = sprintf(
			/* translators: %s: link to the SEO Fix Kit privacy policy */
			esc_html__('Pressing the button sends your home page address to SEO Fix Kit, which loads the page and sends back a score. Nothing is sent before you press it. %s', 'seo-fix-kit-connector'),
			'<a href="' . esc_url(self::SERVICE . '/privacy') . '" target="_blank" rel="noopener">' . esc_html__('Privacy policy', 'seo-fix-kit-connector') . '</a>'
		);
		echo '<div class="wrap seofixkit"><h1>' . esc_html__('SEO Fix Kit', 'seo-fix-kit-connector') . '</h1>';
		echo '<p>' . esc_html__('Check your home page in a real browser for Google and AI search problems.', 'seo-fix-kit-connector') . '</p>';
		echo '<div class="card">';
		if (!is_array($result)) {
			echo '<h2>' . esc_html__('Check your home page', 'seo-fix-kit-connector') . '</h2>';
			echo '<p>' . $privacy . '</p>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped above.
			self::check_form(__('Check my home page', 'seo-fix-kit-connector'));
		} elseif (!empty($result['error'])) {
			echo '<h2>' . esc_html__('The check didn\'t finish', 'seo-fix-kit-connector') . '</h2>';
			echo '<div class="notice notice-error inline"><p>' . esc_html((string) $result['error']) . '</p></div>';
			self::check_form(__('Try again', 'seo-fix-kit-connector'));
		} else {
			$issues = isset($result['issues']) && is_array($result['issues']) ? $result['issues'] : array();
			$score = isset($result['score']) ? (int) $result['score'] : 0;
			echo '<h2>' . esc_html__('Your home page', 'seo-fix-kit-connector') . '</h2>';
			echo '<p class="seofixkit-score">' . esc_html(number_format_i18n($score)) . ' <span>' . esc_html__('out of 100', 'seo-fix-kit-connector') . '</span></p>';
			$critical = isset($issues['critical']) ? (int) $issues['critical'] : 0;
			$warnings = isset($issues['warnings']) ? (int) $issues['warnings'] : 0;
			$notices = isset($issues['notices']) ? (int) $issues['notices'] : 0;
			$line = sprintf(
				/* translators: 1: critical problems, 2: warnings, 3: notices, each already counted with its own word */
				__('%1$s, %2$s, %3$s.', 'seo-fix-kit-connector'),
				/* translators: %s: number of critical problems */
				sprintf(_n('%s critical', '%s critical', $critical, 'seo-fix-kit-connector'), number_format_i18n($critical)),
				/* translators: %s: number of warnings */
				sprintf(_n('%s warning', '%s warnings', $warnings, 'seo-fix-kit-connector'), number_format_i18n($warnings)),
				/* translators: %s: number of notices */
				sprintf(_n('%s notice', '%s notices', $notices, 'seo-fix-kit-connector'), number_format_i18n($notices))
			);
			if (!empty($result['checkedAt'])) {
				$line .= ' ' . sprintf(
					/* translators: %s: date and time of the check */
					__('Checked %s.', 'seo-fix-kit-connector'),
					wp_date(get_option('date_format') . ' ' . get_option('time_format'), (int) $result['checkedAt'])
				);
			}
			echo '<p class="description">' . esc_html($line) . '</p>';
			if (!empty($result['findings']) && is_array($result['findings'])) {
				echo '<table class="widefat striped seofixkit-findings"><thead><tr><th scope="col">' . esc_html__('Severity', 'seo-fix-kit-connector') . '</th><th scope="col">' . esc_html__('Problem', 'seo-fix-kit-connector') . '</th></tr></thead><tbody>';
				$labels = array(
					'critical' => __('Critical', 'seo-fix-kit-connector'),
					'warning' => __('Warning', 'seo-fix-kit-connector'),
					'notice' => __('Notice', 'seo-fix-kit-connector'),
				);
				$shown = 0;
				foreach (array_slice($result['findings'], 0, 10) as $finding) {
					if (is_array($finding)) {
						$severity = isset($finding['severity']) ? (string) $finding['severity'] : 'notice';
						$label = isset($labels[$severity]) ? $labels[$severity] : ucfirst($severity);
						echo '<tr><td><span class="seofixkit-sev seofixkit-sev-' . esc_attr($severity) . '">' . esc_html($label) . '</span></td><td>' . esc_html(self::finding_label($finding)) . '</td></tr>';
						$shown++;
					}
				}
				echo '</tbody></table>';
				$more = max(count($result['findings']), $critical + $warnings + $notices) - $shown;
				if ($shown > 0 && $more > 0) {
					echo '<p class="seofixkit-more">' . esc_html(
						sprintf(
							/* translators: %s: number of problems not listed above */
							_n('And %s more problem.', 'And %s more problems.', $more, 'seo-fix-kit-connector'),
							number_format_i18n($more)
						)
					) . ' <a href="' . esc_url($audit) . '" target="_blank" rel="noopener">' . esc_html__('See them all in the full audit', 'seo-fix-kit-connector') . '</a></p>';
				}
			}
			echo '<div class="seofixkit-actions"><a class="button button-primary" href="' . esc_url($audit) . '" target="_blank" rel="noopener">' . esc_html__('Audit the whole site', 'seo-fix-kit-connector') . '</a></div>';
			echo '<details style="margin-top:16px"><summary>' . esc_html__('Check again', 'seo-fix-kit-connector') . '</summary>';
			echo '<p>' . $privacy . '</p>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped above.
			self::check_form(__('Check my home page again', 'seo-fix-kit-connector'));
			echo '</details>';
		}
		echo '</div>';
		echo '<div class="card"><h2>' . esc_html__('Content score in the block editor', 'seo-fix-kit-connector') . '</h2>';
		echo '<p>' . esc_html__('Open any post and click the chart icon in the top bar to score it against the pages that rank for your search term. Each editor adds their own API key there, saved for their WordPress user only. Site owners can define SEOFIXKIT_API_KEY in wp-config.php instead.', 'seo-fix-kit-connector') . '</p></div>';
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
		return isset($_GET['markdown']); // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- a read-only view of a published post.
	}

	// The home page when it lists the latest posts: it has no post of its own, so its Markdown is an index of the public posts and pages.
	private static function is_posts_home() {
		return is_front_page() && is_home();
	}

	private static function page_markdown_url() {
		if (self::is_posts_home()) {
			return add_query_arg('markdown', '1', home_url('/'));
		}
		return is_singular() ? self::markdown_url(get_queried_object_id()) : '';
	}

	private static function plain($html) {
		return trim(preg_replace('/\s+/', ' ', html_entity_decode(wp_strip_all_tags($html), ENT_QUOTES, 'UTF-8')));
	}

	private static function markdown_line($post) {
		$excerpt = trim(preg_replace('/\s*\[(?:&hellip;|…|\.\.\.)\]\s*$/u', '…', self::plain(get_the_excerpt($post))));
		$line = '- [' . self::plain(get_the_title($post)) . '](' . esc_url_raw(get_permalink($post)) . ')';
		return '' === $excerpt ? $line : $line . ': ' . $excerpt;
	}

	private static function home_markdown() {
		$query = array(
			'post_status' => 'publish',
			'has_password' => false,
			'orderby' => 'date',
			'order' => 'DESC',
			'suppress_filters' => false,
		);
		$posts = get_posts(array_merge($query, array('post_type' => 'post', 'numberposts' => 20)));
		$pages = get_posts(array_merge($query, array('post_type' => 'page', 'numberposts' => 50, 'orderby' => 'menu_order title', 'order' => 'ASC')));
		$markdown = '# ' . self::plain(get_bloginfo('name')) . "\n";
		$tagline = self::plain(get_bloginfo('description'));
		if ('' !== $tagline) {
			$markdown .= "\n" . $tagline . "\n";
		}
		if ($posts) {
			$markdown .= "\n## Latest posts\n\n" . implode("\n", array_map(array(__CLASS__, 'markdown_line'), $posts)) . "\n";
		}
		if ($pages) {
			$markdown .= "\n## Pages\n\n" . implode("\n", array_map(array(__CLASS__, 'markdown_line'), $pages)) . "\n";
		}
		return $markdown;
	}

	private static function send_markdown($markdown, $canonical) {
		status_header(200);
		header('Content-Type: text/markdown; charset=utf-8');
		header('Link: <' . esc_url_raw($canonical) . '>; rel="canonical"', false);
		header('X-Robots-Tag: noindex');
		header('X-Markdown-Tokens: ' . (int) ceil(strlen($markdown) / 4));
		if ('' !== self::content_signal()) {
			header('Content-Signal: ' . self::content_signal());
		}
		echo $markdown; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- plain Markdown body, tags stripped above.
		exit;
	}

	private static function markdown_url($id) {
		$post = get_post($id);
		if (!$post || 'publish' !== get_post_status($post) || post_password_required($post)) {
			return '';
		}
		return add_query_arg('markdown', '1', get_permalink($post));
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

	// Tell AI agents where the page's Markdown version and the sitemap are. The Markdown has its own URL, so no cache can hand it to a visitor.
	public static function agent_headers() {
		if (is_admin() || headers_sent()) {
			return;
		}
		$signal = self::content_signal();
		if ('' !== $signal) {
			header('Content-Signal: ' . $signal);
		}
		$markdown = self::wants_markdown() ? '' : self::page_markdown_url();
		if ('' !== $markdown) {
			header('Link: <' . esc_url_raw($markdown) . '>; rel="alternate"; type="text/markdown"', false);
		}
		$path = isset($_SERVER['REQUEST_URI']) ? (string) wp_parse_url(sanitize_text_field(wp_unslash($_SERVER['REQUEST_URI'])), PHP_URL_PATH) : '';
		$home = (string) wp_parse_url(home_url('/'), PHP_URL_PATH);
		$sitemap = self::sitemap_url();
		if ($sitemap && rtrim($path, '/') === rtrim($home, '/')) {
			header('Link: <' . esc_url_raw($sitemap) . '>; rel="sitemap"', false);
		}
	}

	// Serve a post or page as Markdown at its own URL (?markdown=1), named by the Link header and the head tag.
	public static function markdown() {
		if (!self::wants_markdown()) {
			return;
		}
		if (self::is_posts_home()) {
			self::send_markdown(self::home_markdown(), home_url('/'));
		}
		if (!is_singular()) {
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
		self::send_markdown('# ' . get_the_title($post) . "\n\n" . $text . "\n", get_permalink($post));
	}

	public static function head() {
		if (self::is_posts_home()) {
			echo '<link rel="alternate" type="text/markdown" href="' . esc_url(self::page_markdown_url()) . '" />' . "\n";
		}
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
		$markdown = is_singular() ? self::markdown_url($id) : '';
		if ('' !== $markdown) {
			echo '<link rel="alternate" type="text/markdown" href="' . esc_url($markdown) . '" />' . "\n";
		}
		$json = get_post_meta($id, '_seofixkit_json_ld', true);
		if ('' !== $json) {
			$decoded = json_decode($json);
			if (is_array($decoded) || is_object($decoded)) {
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

= 1.16.0 =
* Nothing is saved over an edit made in WordPress after SEO Fix Kit read the page.
* With Yoast SEO, fixes and Undo keep % signs, "<" and addresses exactly.
* Undoing added alt text leaves no extra space in the image tag.

= 1.15.0 =
* Undo puts back exactly what a page had, including % signs, missing alt text and Rank Math's other robots settings.
* Redirects work for non-English addresses and keep a 302 as a 302.

= 1.14.0 =
* New: updates from seofixkit.com install only when the download matches the published checksum.
* New: the content score sidebar shows when it is scoring and lets you remove your API key.
* New: when your home page lists your latest posts, AI agents get a Markdown index of your posts and pages.
* Fix: the Markdown copy for AI agents has its own address (?markdown=1), so a cache can't show it to visitors.
* Fix: clearer figures, counts and errors in the Search Console widget and under Tools > SEO Fix Kit.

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

/** @type {[string | RegExp, string][]} */
const WORDPRESS_ORG_REMOVALS = [
  [" * Update URI: https://seofixkit.com/\n", ""],
  ["\t\tadd_filter('update_plugins_seofixkit.com', array(__CLASS__, 'update_check'), 10, 3);\n", ""],
  ["\t\tadd_filter('pre_set_site_transient_update_plugins', array(__CLASS__, 'update_transient'));\n", ""],
  ["\t\tadd_filter('upgrader_pre_download', array(__CLASS__, 'update_download'), 10, 4);\n", ""],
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

export const WORDPRESS_PLUGIN_ZIP_DATE = new Date("2026-01-01T00:00:00Z");

/** @param {{ wordpressOrg?: boolean }} [options]
 * @returns {Uint8Array} the plugin zip. Every entry carries WORDPRESS_PLUGIN_ZIP_DATE, so the same plugin files always
 * make the same bytes and the same sha256.
 */
export function wordpressPluginZip({ wordpressOrg = false } = {}) {
  return zipFiles(wordpressPluginFiles({ wordpressOrg }), WORDPRESS_PLUGIN_ZIP_DATE);
}

/** @param {{ wordpressOrg?: boolean }} [options]
 * @returns {Promise<string>} the zip's sha256 in lowercase hex, which the update check publishes and the plugin checks
 */
export async function wordpressPluginZipSha256({ wordpressOrg = false } = {}) {
  const digest = await crypto.subtle.digest("SHA-256", wordpressPluginZip({ wordpressOrg }));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
