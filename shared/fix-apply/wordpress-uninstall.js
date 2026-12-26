import { WORDPRESS_APP_ID } from "./wordpress.js";

export const WORDPRESS_UNINSTALLED_META = [
  "_seofixkit_title",
  "_seofixkit_description",
  "_seofixkit_canonical",
  "_seofixkit_og_title",
  "_seofixkit_og_description",
  "_seofixkit_og_image",
  "_seofixkit_json_ld",
  "_seofixkit_robots"
];

export const WORDPRESS_PLUGIN_UNINSTALL_PHP = String.raw`<?php
/**
 * Runs when SEO Fix Kit Connector is deleted from Plugins. Removes everything this plugin stored:
 * its saved check result, the fields it kept itself when no SEO plugin was active, and the
 * application passwords SEO Fix Kit was given. Titles and descriptions written into Yoast SEO,
 * Rank Math, SEOPress or All in One SEO stay, because they belong to that plugin now; undo them
 * from your SEO Fix Kit report before uninstalling if you want them back as they were.
 */

if (!defined('WP_UNINSTALL_PLUGIN')) {
	exit;
}

delete_option('seofixkit_last_check');
delete_site_transient('seofixkit_update_info');
delete_metadata('user', 0, 'seofixkit_api_key', '', true);

foreach (${JSON.stringify(WORDPRESS_UNINSTALLED_META).replace(/^\[/, "array(").replace(/\]$/, ")")} as $seofixkit_key) {
	delete_post_meta_by_key($seofixkit_key);
}

if (class_exists('WP_Application_Passwords')) {
	foreach (get_users(array('fields' => 'ID', 'capability' => 'edit_posts')) as $seofixkit_user) {
		foreach (WP_Application_Passwords::get_user_application_passwords($seofixkit_user) as $seofixkit_password) {
			if (isset($seofixkit_password['app_id']) && '${WORDPRESS_APP_ID}' === $seofixkit_password['app_id']) {
				WP_Application_Passwords::delete_application_password($seofixkit_user, $seofixkit_password['uuid']);
			}
		}
	}
}
`;
