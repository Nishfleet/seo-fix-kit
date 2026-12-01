export const WORDPRESS_PLUGIN_VERSION = "1.0.0";
export const WORDPRESS_PLUGIN_SLUG = "seo-fix-kit-connector";

export const WORDPRESS_PLUGIN_PHP = String.raw`<?php
/**
 * Plugin Name: SEO Fix Kit Connector
 * Plugin URI: https://seofixkit.com/
 * Description: Lets SEO Fix Kit apply the SEO fixes you approve (titles, meta descriptions, canonical URLs, social share tags and structured data) and undo them. Writes into Yoast SEO, Rank Math, SEOPress or All in One SEO when one is active.
 * Version: ${WORDPRESS_PLUGIN_VERSION}
 * Requires at least: 5.6
 * Requires PHP: 7.4
 * Author: SEO Fix Kit
 * License: GPLv2 or later
 * Text Domain: seo-fix-kit-connector
 */

if (!defined('ABSPATH')) {
	exit;
}

final class SEOFixKit_Connector {
	const NS = 'seofixkit/v1';
	const FIELDS = array('title', 'description', 'canonical', 'og:title', 'og:description', 'og:image', 'jsonLd');

	public static function boot() {
		add_action('rest_api_init', array(__CLASS__, 'routes'));
		add_action('wp_head', array(__CLASS__, 'head'), 1);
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
				'args' => array('id' => array('required' => true, 'type' => 'integer')),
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
		return $out;
	}

	public static function read($request) {
		$id = absint($request['id']);
		return array('id' => $id, 'seoPlugin' => self::seo_plugin(), 'fields' => self::get_fields($id));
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
		foreach ($fields as $field => $value) {
			if (!in_array($field, self::FIELDS, true)) {
				return new WP_Error('seofixkit_bad_field', 'Unknown field ' . sanitize_key($field), array('status' => 400));
			}
			$cleaned = self::clean($field, $value);
			if (null === $cleaned) {
				return new WP_Error('seofixkit_bad_json', 'The structured data is not valid JSON.', array('status' => 400));
			}
			$clean[$field] = $cleaned;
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
		clean_post_cache($id);
		do_action('seofixkit_fields_updated', $id, $clean);
		return self::read($request);
	}

	public static function document_title($title) {
		if ('' !== self::seo_plugin() || !is_singular()) {
			return $title;
		}
		$own = get_post_meta(get_queried_object_id(), '_seofixkit_title', true);
		return '' !== $own ? $own : $title;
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
					$content = 'og:image' === $property ? esc_url($value) : esc_attr($value);
					echo '<meta property="' . esc_attr($property) . '" content="' . $content . '" />' . "\n";
				}
			}
		}
		$json = get_post_meta($id, '_seofixkit_json_ld', true);
		if ('' !== $json) {
			$decoded = json_decode($json, true);
			if (is_array($decoded)) {
				echo '<script type="application/ld+json">' . wp_json_encode($decoded, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP) . '</script>' . "\n";
			}
		}
	}
}

SEOFixKit_Connector::boot();
`;

export const WORDPRESS_PLUGIN_README = `=== SEO Fix Kit Connector ===
Contributors: seofixkit
Tags: seo, meta description, schema, canonical, open graph
Requires at least: 5.6
Tested up to: 6.9
Requires PHP: 7.4
Stable tag: ${WORDPRESS_PLUGIN_VERSION}
License: GPLv2 or later

Apply the SEO fixes you approve in SEO Fix Kit straight into WordPress, and undo them in one click.

== Description ==

SEO Fix Kit audits your site and drafts fixes. With this plugin active, you can approve a fix in SEO Fix Kit and it is written into WordPress:

* Titles and meta descriptions
* Canonical URLs
* Social share title, description and image
* Structured data (JSON-LD)

If Yoast SEO, Rank Math, SEOPress or All in One SEO is active, fixes are written into that plugin's own fields, so you keep editing them where you always have. Without one, this plugin prints the tags itself.

The plugin adds no settings page and makes no outbound requests. SEO Fix Kit connects with a WordPress Application Password that you approve, which you can revoke at any time under Users > Profile > Application Passwords.
`;
