<?php
/**
 * Plugin Name: DBS SEO Connector
 * Description: Lets DBS Marketing Hub apply approved on-page SEO fixes (titles, meta descriptions, H1s, image alt text, canonical, indexing, schema, social tags and 301 redirects). Works with Yoast SEO, Rank Math and SEOPress, or on its own.
 * Version: 1.7.0
 * Requires at least: 5.9
 * Requires PHP: 7.4
 * Author: Marketing With DBS
 * License: GPL-2.0-or-later
 */

if (!defined('ABSPATH')) exit;

define('DBS_SEO_VERSION', '1.7.0');
// Where updates come from, and the public key every update must be signed with. Both are filled in by
// DBS Marketing Hub when the plugin is downloaded. Without them the plugin never updates itself.
define('DBS_SEO_UPDATE_URL', '');
define('DBS_SEO_UPDATE_KEY', '');

/* ─── Which SEO plugin stores the fields ─────────────────────────── */

function dbs_seo_engine() {
	if (defined('WPSEO_VERSION')) return 'yoast';
	if (defined('RANK_MATH_VERSION') || class_exists('RankMath')) return 'rankmath';
	if (defined('SEOPRESS_VERSION')) return 'seopress';
	return 'none';
}

function dbs_seo_meta_key($engine, $field) {
	$map = array(
		'yoast'    => array('title' => '_yoast_wpseo_title', 'meta' => '_yoast_wpseo_metadesc', 'canonical' => '_yoast_wpseo_canonical', 'og_title' => '_yoast_wpseo_opengraph-title', 'og_description' => '_yoast_wpseo_opengraph-description'),
		'rankmath' => array('title' => 'rank_math_title', 'meta' => 'rank_math_description', 'canonical' => 'rank_math_canonical_url', 'og_title' => 'rank_math_facebook_title', 'og_description' => 'rank_math_facebook_description'),
		'seopress' => array('title' => '_seopress_titles_title', 'meta' => '_seopress_titles_desc', 'canonical' => '_seopress_robots_canonical', 'og_title' => '_seopress_social_fb_title', 'og_description' => '_seopress_social_fb_desc'),
		'none'     => array('title' => '_dbs_seo_title', 'meta' => '_dbs_seo_meta', 'canonical' => '_dbs_seo_canonical', 'og_title' => '_dbs_seo_og_title', 'og_description' => '_dbs_seo_og_description'),
	);
	return isset($map[$engine][$field]) ? $map[$engine][$field] : null;
}

/* ─── Find the post behind a public URL ──────────────────────────── */

function dbs_seo_same_site($url) {
	$a = wp_parse_url(home_url('/'), PHP_URL_HOST);
	$b = wp_parse_url($url, PHP_URL_HOST);
	if (!$a || !$b) return false;
	return preg_replace('/^www\./i', '', strtolower($a)) === preg_replace('/^www\./i', '', strtolower($b));
}

function dbs_seo_path($url) {
	$p = wp_parse_url($url, PHP_URL_PATH);
	$p = '/' . trim((string) $p, '/');
	return strtolower(untrailingslashit($p) === '' ? '/' : untrailingslashit($p));
}

/** @return array|WP_Error  array('type' => 'post'|'home', 'id' => int) */
function dbs_seo_resolve($url) {
	if (!is_string($url) || !preg_match('#^https?://#i', $url) || !dbs_seo_same_site($url)) {
		return new WP_Error('dbs_seo_url', 'The address does not belong to this website.', array('status' => 400));
	}
	$query = (string) wp_parse_url($url, PHP_URL_QUERY);
	if ($query !== '') {
		parse_str($query, $q);
		$qid = 0;
		if (count($q) === 1 && isset($q['p']) && is_string($q['p']) && ctype_digit($q['p'])) $qid = (int) $q['p'];
		elseif (count($q) === 1 && isset($q['page_id']) && is_string($q['page_id']) && ctype_digit($q['page_id'])) $qid = (int) $q['page_id'];
		if ($qid > 0 && get_post($qid)) return array('type' => 'post', 'id' => $qid);
		return new WP_Error('dbs_seo_query', 'Addresses with a query string are not supported, except ?p=ID or ?page_id=ID of an existing post.', array('status' => 400));
	}
	$path = dbs_seo_path($url);
	$home_path = dbs_seo_path(home_url('/'));
	if ($path === $home_path) {
		if (get_option('show_on_front') === 'page' && (int) get_option('page_on_front')) return array('type' => 'post', 'id' => (int) get_option('page_on_front'));
		return array('type' => 'home', 'id' => 0);
	}
	$id = url_to_postid($url);
	if (!$id && function_exists('wc_get_page_id')) {
		$shop = (int) wc_get_page_id('shop');
		if ($shop > 0 && dbs_seo_path(get_permalink($shop)) === $path) $id = $shop;
	}
	if (!$id) return new WP_Error('dbs_seo_not_found', 'No post, page or product matches this address. Category and tag archives are not supported yet.', array('status' => 404));
	return array('type' => 'post', 'id' => (int) $id);
}

/* ─── Read and write one field ───────────────────────────────────── */

function dbs_seo_robots_get($engine, $id) {
	if ($engine === 'yoast') return get_post_meta($id, '_yoast_wpseo_meta-robots-noindex', true) === '1' ? 'noindex' : 'index';
	if ($engine === 'rankmath') { $r = get_post_meta($id, 'rank_math_robots', true); return is_array($r) && in_array('noindex', $r, true) ? 'noindex' : 'index'; }
	if ($engine === 'seopress') return get_post_meta($id, '_seopress_robots_index', true) === 'yes' ? 'noindex' : 'index';
	return get_post_meta($id, '_dbs_seo_noindex', true) === '1' ? 'noindex' : 'index';
}

function dbs_seo_robots_set($engine, $id, $value) {
	$no = $value === 'noindex';
	if ($engine === 'yoast') update_post_meta($id, '_yoast_wpseo_meta-robots-noindex', $no ? '1' : '2');
	elseif ($engine === 'rankmath') {
		$r = get_post_meta($id, 'rank_math_robots', true);
		$r = is_array($r) ? array_values(array_diff($r, array('index', 'noindex'))) : array();
		$r[] = $no ? 'noindex' : 'index';
		update_post_meta($id, 'rank_math_robots', $r);
	} elseif ($engine === 'seopress') { if ($no) update_post_meta($id, '_seopress_robots_index', 'yes'); else delete_post_meta($id, '_seopress_robots_index'); }
	else { if ($no) update_post_meta($id, '_dbs_seo_noindex', '1'); else delete_post_meta($id, '_dbs_seo_noindex'); }
}

function dbs_seo_image_key($src) {
	$p = wp_parse_url($src, PHP_URL_PATH);
	$f = strtolower(rawurldecode(basename((string) $p)));
	$f = preg_replace('/-\d+x\d+(?=\.[a-z0-9]+$)/', '', $f);
	return preg_replace('/-scaled(?=\.[a-z0-9]+$)/', '', $f);
}

function dbs_seo_attachment($src) {
	$id = attachment_url_to_postid($src);
	if (!$id) $id = attachment_url_to_postid(preg_replace('/-\d+x\d+(?=\.[a-z0-9]+$)/i', '', $src));
	if (!$id) $id = attachment_url_to_postid(preg_replace('/(\.[a-z0-9]+)$/i', '-scaled$1', preg_replace('/-\d+x\d+(?=\.[a-z0-9]+$)/i', '', $src)));
	return (int) $id;
}

/** Current alt of the first matching <img> in the content, or null when the image is not in the content. */
function dbs_seo_content_alt_get($content, $src) {
	$key = dbs_seo_image_key($src);
	if (!preg_match_all('/<img\b[^>]*>/i', $content, $all)) return null;
	foreach ($all[0] as $tag) {
		if (preg_match('/\bsrc\s*=\s*["\']([^"\']+)["\']/i', $tag, $s) && dbs_seo_image_key($s[1]) === $key) {
			return preg_match('/\balt\s*=\s*"([^"]*)"|\balt\s*=\s*\'([^\']*)\'/i', $tag, $a) ? html_entity_decode(isset($a[2]) && $a[2] !== '' ? $a[2] : $a[1], ENT_QUOTES) : '';
		}
	}
	return null;
}

/** Sets alt on every <img> in the content whose file name matches. Returns the new content. */
function dbs_seo_content_alt($content, $src, $alt) {
	$key = dbs_seo_image_key($src);
	return preg_replace_callback('/<img\b[^>]*>/i', function ($m) use ($key, $alt) {
		$tag = $m[0];
		if (!preg_match('/\bsrc\s*=\s*["\']([^"\']+)["\']/i', $tag, $s) || dbs_seo_image_key($s[1]) !== $key) return $tag;
		$a = 'alt="' . esc_attr($alt) . '"';
		return preg_match('/\balt\s*=\s*("[^"]*"|\'[^\']*\')/i', $tag) ? preg_replace('/\balt\s*=\s*("[^"]*"|\'[^\']*\')/i', $a, $tag, 1) : preg_replace('/^<img\b/i', '<img ' . $a, $tag, 1);
	}, $content);
}

function dbs_seo_redirects() {
	$r = get_option('dbs_seo_redirects', array());
	return is_array($r) ? $r : array();
}

function dbs_seo_purge($id) {
	if ($id) {
		clean_post_cache($id);
		if (function_exists('rocket_clean_post')) rocket_clean_post($id);
		if (function_exists('w3tc_flush_post')) w3tc_flush_post($id);
		if (function_exists('wp_cache_post_change')) wp_cache_post_change($id);
		do_action('litespeed_purge_post', $id);
		$url = get_permalink($id);
		if ($url) { do_action('sg_cachepress_purge_url', $url); do_action('breeze_clear_all_cache'); }
	} else {
		if (function_exists('rocket_clean_domain')) rocket_clean_domain();
		if (function_exists('w3tc_flush_all')) w3tc_flush_all();
		do_action('litespeed_purge_all');
	}
}

/**
 * Writes one field and returns the value it replaced, so the app can roll it back.
 * @return array|WP_Error
 */
function dbs_seo_apply(WP_REST_Request $req) {
	$url = (string) $req->get_param('url');
	$field = (string) $req->get_param('field');
	$value = $req->get_param('value');
	$value = is_string($value) ? $value : '';
	$target = (array) $req->get_param('target');
	$engine = dbs_seo_engine();

	if ($field === 'redirect') {
		if (!current_user_can('manage_options')) return new WP_Error('dbs_seo_forbidden', 'Redirects need an administrator login.', array('status' => 403));
		$from = isset($target['from']) ? (string) $target['from'] : $url;
		if (!dbs_seo_same_site($from)) return new WP_Error('dbs_seo_url', 'The old address does not belong to this website.', array('status' => 400));
		if ($value !== '' && (!preg_match('#^https?://#i', $value) || !dbs_seo_same_site($value))) return new WP_Error('dbs_seo_url', 'Redirects can only point to pages on this website.', array('status' => 400));
		$key = dbs_seo_path($from);
		if ($key === '/') return new WP_Error('dbs_seo_url', 'The home page cannot be redirected.', array('status' => 400));
		$all = dbs_seo_redirects();
		$before = isset($all[$key]['to']) ? $all[$key]['to'] : '';
		if ($value === '') unset($all[$key]); else $all[$key] = array('to' => esc_url_raw($value), 'at' => time());
		update_option('dbs_seo_redirects', $all, false);
		dbs_seo_purge(0);
		return array('before' => $before, 'object' => array('type' => 'redirect', 'path' => $key), 'engine' => $engine);
	}

	if ($field === 'site_file') {
		if (!current_user_can('manage_options')) return new WP_Error('dbs_seo_forbidden', 'Site files need an administrator login.', array('status' => 403));
		$path = isset($target['path']) ? (string) $target['path'] : '';
		if (!dbs_seo_site_file_ok($path)) return new WP_Error('dbs_seo_path', 'Only /llms.txt and an IndexNow key file (/<32 hex>.txt) can be published.', array('status' => 400));
		if (strlen($value) > 100000) return new WP_Error('dbs_seo_value', 'The file is too large.', array('status' => 400));
		$files = dbs_seo_site_files();
		$before = isset($files[$path]) ? $files[$path] : '';
		if ($value === '') unset($files[$path]); else $files[$path] = str_replace("\r\n", "\n", $value);
		update_option('dbs_seo_site_files', $files, false);
		dbs_seo_purge(0);
		return array('before' => $before, 'object' => array('type' => 'site_file', 'path' => $path), 'engine' => $engine);
	}

	$obj = dbs_seo_resolve($url);
	if (is_wp_error($obj)) return $obj;

	if ($obj['type'] === 'home') {
		if ($field !== 'schema') return new WP_Error('dbs_seo_home', 'This home page shows latest posts; set its title and description in your SEO plugin settings.', array('status' => 400));
		if (!current_user_can('manage_options')) return new WP_Error('dbs_seo_forbidden', 'The home page needs an administrator login.', array('status' => 403));
		$before = (string) get_option('dbs_seo_home_schema', '');
		if ($value === '') delete_option('dbs_seo_home_schema');
		else { $s = dbs_seo_clean_schema($value); if (is_wp_error($s)) return $s; update_option('dbs_seo_home_schema', $s, false); }
		dbs_seo_purge(0);
		return array('before' => $before, 'object' => $obj, 'engine' => $engine);
	}

	$id = $obj['id'];
	if (!current_user_can('edit_post', $id)) return new WP_Error('dbs_seo_forbidden', 'This login cannot edit that page.', array('status' => 403));
	$before = '';

	switch ($field) {
		case 'title': case 'meta': case 'og_title': case 'og_description': case 'canonical':
			$key = dbs_seo_meta_key($engine, $field);
			$before = (string) get_post_meta($id, $key, true);
			$clean = $field === 'canonical' ? esc_url_raw($value) : sanitize_text_field($value);
			if ($clean === '') delete_post_meta($id, $key); else update_post_meta($id, $key, $clean);
			break;
		case 'noindex':
			$before = dbs_seo_robots_get($engine, $id);
			dbs_seo_robots_set($engine, $id, $value === 'noindex' ? 'noindex' : 'index');
			break;
		case 'schema':
			$before = (string) get_post_meta($id, '_dbs_seo_schema', true);
			if ($value === '') delete_post_meta($id, '_dbs_seo_schema');
			else { $s = dbs_seo_clean_schema($value); if (is_wp_error($s)) return $s; update_post_meta($id, '_dbs_seo_schema', wp_slash($s)); }
			break;
		case 'h1':
			$post = get_post($id);
			$text = sanitize_text_field($value);
			if ($text === '') return new WP_Error('dbs_seo_value', 'The heading cannot be empty.', array('status' => 400));
			$builder = dbs_seo_page_builder($id);
			if ($builder === 'Elementor') {
				$r = dbs_seo_elementor_h1($id, $text, $target);
				if (is_wp_error($r)) return $r;
				dbs_seo_purge($id);
				return array('before' => $r['before'], 'object' => array_merge($obj, array('elementor' => $r['restore'])), 'engine' => $engine);
			}
			if ($builder) return new WP_Error('dbs_seo_builder', 'This page is built with ' . $builder . '. Change the main heading to H1 in ' . $builder . '.', array('status' => 409));
			if (preg_match('/<h1\b([^>]*)>([\s\S]*?)<\/h1>/i', $post->post_content, $m)) {
				$before = trim(wp_strip_all_tags($m[2]));
				$content = preg_replace('/<h1\b([^>]*)>[\s\S]*?<\/h1>/i', '<h1$1>' . esc_html($text) . '</h1>', $post->post_content, 1);
				$r = wp_update_post(wp_slash(array('ID' => $id, 'post_content' => $content)), true);
			} else {
				$before = $post->post_title;
				$r = wp_update_post(wp_slash(array('ID' => $id, 'post_title' => $text)), true);
			}
			if (is_wp_error($r)) return $r;
			break;
		case 'content_blocks':
			$r = dbs_seo_apply_blocks($id, $value);
			if (is_wp_error($r)) return $r;
			dbs_seo_purge($id);
			return array('before' => $r['before'], 'object' => array_merge($obj, array('restore' => $r['restore'])), 'engine' => $engine, 'changed' => isset($r['changed']) ? $r['changed'] : 0);
		case 'content':
			$builder = dbs_seo_page_builder($id);
			if ($builder) return new WP_Error('dbs_seo_builder', 'This page is built with ' . $builder . ', so its text lives in the builder, not the post content. Update it in ' . $builder . ' instead.', array('status' => 409));
			$post = get_post($id);
			$before = $post->post_content;
			// Replacing the whole content would drop images, buttons and layout blocks. Only an undo may do that.
			if (empty($target['rollback']) && dbs_seo_has_layout($before)) return new WP_Error('dbs_seo_layout', 'This page has images, buttons or layout blocks, so its whole content cannot be replaced. Update the app; it now edits only the text inside each block.', array('status' => 409));
			$html = current_user_can('unfiltered_html') ? $value : wp_kses_post($value);
			if (trim(wp_strip_all_tags($html)) === '') return new WP_Error('dbs_seo_value', 'The new content is empty.', array('status' => 400));
			$r = wp_update_post(wp_slash(array('ID' => $id, 'post_content' => $html)), true); // WordPress also keeps a revision
			if (is_wp_error($r)) return $r;
			break;
		case 'alt':
			$src = isset($target['src']) ? (string) $target['src'] : '';
			if ($src === '') return new WP_Error('dbs_seo_value', 'Missing image address.', array('status' => 400));
			$alt = sanitize_text_field($value);
			$post = get_post($id);
			$before = dbs_seo_content_alt_get($post->post_content, $src);
			$att = dbs_seo_attachment($src);
			if ($att) { if ($before === null) $before = (string) get_post_meta($att, '_wp_attachment_image_alt', true); update_post_meta($att, '_wp_attachment_image_alt', $alt); }
			$before = (string) $before;
			$content = dbs_seo_content_alt($post->post_content, $src, $alt);
			if ($content !== $post->post_content) {
				$r = wp_update_post(wp_slash(array('ID' => $id, 'post_content' => $content)), true);
				if (is_wp_error($r)) return $r;
			} elseif (!$att) {
				return new WP_Error('dbs_seo_not_found', 'That image was not found in the media library or in this page\'s content. It may come from the theme.', array('status' => 404));
			}
			break;
		default:
			return new WP_Error('dbs_seo_field', 'Unsupported field.', array('status' => 400));
	}
	dbs_seo_purge($id);
	return array('before' => $before, 'object' => $obj, 'engine' => $engine);
}

/** @return string|WP_Error  Re-encoded JSON that cannot break out of a <script> tag. */
function dbs_seo_clean_schema($raw) {
	$data = json_decode($raw, true);
	if (!is_array($data)) return new WP_Error('dbs_seo_value', 'Structured data must be a JSON object or array.', array('status' => 400));
	return wp_json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP);
}

/** Name of the page builder that owns this page's layout, or '' when the post content is the page text. */
function dbs_seo_page_builder($id) {
	if (get_post_meta($id, '_elementor_edit_mode', true) === 'builder') return 'Elementor';
	if (get_post_meta($id, '_et_pb_use_builder', true) === 'on') return 'Divi';
	if (get_post_meta($id, '_fl_builder_enabled', true)) return 'Beaver Builder';
	if (get_post_meta($id, '_bricks_page_content_2', true)) return 'Bricks';
	if (get_post_meta($id, 'ct_builder_shortcodes', true) || get_post_meta($id, '_ct_builder_json', true)) return 'Oxygen';
	if (get_post_meta($id, '_wpb_vc_js_status', true) === 'true') return 'WPBakery';
	return '';
}

/* ─── Elementor: headings live in the _elementor_data layout, not in post_content ─── */

/** Heading-like widgets in document order: array of array('path' => [...indexes], 'type', 'size', 'text'). */
function dbs_seo_elementor_headings($elements, $path = array(), &$out = array()) {
	foreach ((array) $elements as $i => $el) {
		if (!is_array($el)) continue;
		$p = array_merge($path, array($i));
		$type = isset($el['widgetType']) ? $el['widgetType'] : '';
		if (isset($el['elType']) && $el['elType'] === 'widget' && in_array($type, array('heading', 'theme-post-title', 'theme-page-title'), true)) {
			$st = isset($el['settings']) && is_array($el['settings']) ? $el['settings'] : array();
			$size = !empty($st['header_size']) ? $st['header_size'] : ($type === 'heading' ? 'h2' : 'h1');
			$out[] = array('path' => $p, 'id' => isset($el['id']) ? $el['id'] : '', 'type' => $type, 'size' => $size, 'raw' => isset($st['title']) ? (string) $st['title'] : '', 'text' => isset($st['title']) ? trim(wp_strip_all_tags($st['title'])) : '');
		}
		if (!empty($el['elements'])) dbs_seo_elementor_headings($el['elements'], array_merge($p, array('elements')), $out);
	}
	return $out;
}

function &dbs_seo_elementor_node(&$data, $path) {
	$node = &$data;
	foreach ($path as $k) $node = &$node[$k];
	return $node;
}

/**
 * Sets the page's H1 inside Elementor: changes the existing H1 widget's text, or turns the first heading into an H1.
 * Styling is untouched. $target may carry 'element' + 'tag' to restore an earlier state (rollback).
 * @return array|WP_Error  array('before' => old text, 'restore' => array('element' => id, 'tag' => old tag))
 */
function dbs_seo_elementor_h1($id, $text, $target) {
	$raw = get_post_meta($id, '_elementor_data', true);
	$data = is_array($raw) ? $raw : json_decode((string) $raw, true);
	if (!is_array($data)) return new WP_Error('dbs_seo_elementor', 'The Elementor layout of this page could not be read.', array('status' => 409));
	$all = dbs_seo_elementor_headings($data);
	$pick = null;
	if (!empty($target['element'])) { foreach ($all as $h) if ($h['id'] === $target['element']) { $pick = $h; break; } }
	if (!$pick) foreach ($all as $h) if ($h['size'] === 'h1') { $pick = $h; break; }
	if (!$pick) foreach ($all as $h) if ($h['type'] === 'heading') { $pick = $h; break; }
	if (!$pick) return new WP_Error('dbs_seo_elementor', 'This Elementor page has no heading widget. Its heading may come from a Theme Builder template, which is shared by other pages; add an H1 heading in Elementor instead.', array('status' => 409));
	$node = &dbs_seo_elementor_node($data, $pick['path']);
	if (!isset($node['settings']) || !is_array($node['settings'])) $node['settings'] = array();
	$restore = array('element' => $pick['id'], 'tag' => $pick['size'], 'raw' => $pick['raw']);
	if ($pick['type'] === 'heading') {
		// On rollback, put back the original formatting (e.g. bold words) when the text matches it.
		$raw = isset($target['raw']) ? (string) $target['raw'] : '';
		$node['settings']['title'] = $raw !== '' && trim(wp_strip_all_tags($raw)) === $text ? wp_kses_post($raw) : esc_html($text);
	} else {
		// Post/Page Title widgets show the WordPress title.
		$post = get_post($id);
		$pick['text'] = $post->post_title;
		$r = wp_update_post(wp_slash(array('ID' => $id, 'post_title' => $text)), true);
		if (is_wp_error($r)) return $r;
	}
	$node['settings']['header_size'] = !empty($target['tag']) && preg_match('/^(h[1-6]|div|span|p)$/', $target['tag']) ? $target['tag'] : 'h1';
	unset($node);
	update_post_meta($id, '_elementor_data', wp_slash(wp_json_encode($data)));
	dbs_seo_elementor_flush($id);
	return array('before' => $pick['text'], 'restore' => $restore);
}

/* ─── Text blocks: read the page's structure and edit only the words inside it ───
 * Images, buttons, columns, spacing and styles are never touched: the app changes the text
 * inside headings, paragraphs and list items, keyed by block id, and the page keeps its design. */

/** Inline formatting the app may send inside a block. */
function dbs_seo_inline_tags($blocky = false) {
	$t = array('a' => array('href' => true, 'title' => true, 'target' => true, 'rel' => true), 'strong' => array(), 'em' => array(), 'b' => array(), 'i' => array(), 'br' => array(), 'span' => array('class' => true, 'style' => true), 'mark' => array('class' => true, 'style' => true), 'code' => array(), 'sub' => array(), 'sup' => array());
	if ($blocky) $t += array('p' => array(), 'ul' => array(), 'ol' => array(), 'li' => array());
	return $t;
}

function dbs_seo_text($html) { return trim(preg_replace('/\s+/', ' ', html_entity_decode(wp_strip_all_tags((string) $html), ENT_QUOTES, 'UTF-8'))); }

/** Text that must not be rewritten: shortcodes and embedded forms. */
function dbs_seo_locked($inner) { return (bool) preg_match('/\[[a-z][\w-]*[\s\]\/]|<(img|iframe|form|input|button|script|svg|video|audio)\b/i', $inner); }

/** Blocks whose text is somebody's words or a control, never rewritten. */
function dbs_seo_gb_skip($name) { return in_array($name, array('core/quote', 'core/pullquote', 'core/buttons', 'core/button', 'core/table', 'core/code', 'core/preformatted', 'core/html', 'core/shortcode', 'core/block', 'core/navigation', 'core/form'), true) || strpos((string) $name, 'woocommerce/') === 0; }

function dbs_seo_gb_collect($blocks, $path, &$out, &$kept) {
	foreach ($blocks as $i => $b) {
		$p = $path === '' ? (string) $i : $path . '.' . $i;
		$name = $b['blockName'];
		if ($name === null) continue; // whitespace between blocks (or classic HTML, left alone)
		$leaf = empty($b['innerBlocks']);
		if ($leaf && in_array($name, array('core/paragraph', 'core/heading', 'core/list-item'), true)) {
			$tag = $name === 'core/paragraph' ? 'p' : ($name === 'core/heading' ? 'h[1-6]' : 'li');
			if (preg_match('#^\s*<(' . $tag . ')\b[^>]*>([\s\S]*)</\1>\s*$#i', $b['innerHTML'], $m) && !dbs_seo_locked($m[2]) && dbs_seo_text($m[2]) !== '') {
				$kind = $name === 'core/paragraph' ? 'paragraph' : ($name === 'core/heading' ? 'heading' : 'item');
				$row = array('id' => 'b:' . $p, 'kind' => $kind, 'html' => trim($m[2]), 'text' => dbs_seo_text($m[2]));
				if ($kind === 'heading') $row['level'] = (int) substr($m[1], 1);
				$out[] = $row;
			} else $kept++;
			continue;
		}
		if ($leaf && $name === 'core/list') { // lists saved before WordPress 6.1 keep their items as plain HTML
			preg_match_all('#<li\b[^>]*>([\s\S]*?)</li>#i', $b['innerHTML'], $mm);
			foreach ($mm[1] as $n => $inner) {
				if (preg_match('#<(li|ul|ol)\b#i', $inner) || dbs_seo_locked($inner) || dbs_seo_text($inner) === '') continue;
				$out[] = array('id' => 'b:' . $p . '#' . $n, 'kind' => 'item', 'html' => trim($inner), 'text' => dbs_seo_text($inner));
			}
			continue;
		}
		if (dbs_seo_gb_skip($name) || $leaf) { $kept++; continue; }
		dbs_seo_gb_collect($b['innerBlocks'], $p, $out, $kept);
	}
}

/** Classic editor content: top-level p / h1-h6 / li elements that hold only text. Quotes are left alone. */
function dbs_seo_classic_matches($content) {
	$skip = array();
	if (preg_match_all('#<(blockquote|table|form|pre)\b[\s\S]*?</\1>#i', $content, $q, PREG_OFFSET_CAPTURE)) foreach ($q[0] as $x) $skip[] = array($x[1], $x[1] + strlen($x[0]));
	preg_match_all('#<(p|h[1-6]|li)\b[^>]*>((?:(?!<(?:p|h[1-6]|li|div|ul|ol|table|figure|section|blockquote)\b)[\s\S])*?)</\1>#i', $content, $m, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
	$out = array();
	foreach ($m as $x) {
		$at = $x[0][1];
		foreach ($skip as $r) if ($at >= $r[0] && $at < $r[1]) continue 2;
		if (dbs_seo_locked($x[2][0]) || dbs_seo_text($x[2][0]) === '') continue;
		$out[] = array('tag' => strtolower($x[1][0]), 'start' => $x[2][1], 'len' => strlen($x[2][0]), 'inner' => $x[2][0]);
	}
	return $out;
}

function dbs_seo_elementor_text($elements, &$out, &$kept) {
	foreach ((array) $elements as $el) {
		if (!is_array($el)) continue;
		if (isset($el['elType']) && $el['elType'] === 'widget') {
			$type = isset($el['widgetType']) ? $el['widgetType'] : '';
			$st = isset($el['settings']) && is_array($el['settings']) ? $el['settings'] : array();
			$key = $type === 'heading' ? 'title' : ($type === 'text-editor' ? 'editor' : '');
			if ($key && !empty($el['id']) && isset($st[$key]) && !dbs_seo_locked($st[$key]) && dbs_seo_text($st[$key]) !== '') {
				$row = array('id' => 'e:' . $el['id'], 'kind' => $type === 'heading' ? 'heading' : 'text', 'html' => trim((string) $st[$key]), 'text' => dbs_seo_text($st[$key]));
				if ($type === 'heading') $row['level'] = (int) substr(!empty($st['header_size']) && preg_match('/^h[1-6]$/', $st['header_size']) ? $st['header_size'] : 'h2', 1);
				$out[] = $row;
			} else $kept++;
		}
		if (!empty($el['elements'])) dbs_seo_elementor_text($el['elements'], $out, $kept);
	}
}

/** What the page is, how it is built, and its editable text blocks in reading order. */
function dbs_seo_structure_of($url) {
	$obj = dbs_seo_resolve($url);
	if (is_wp_error($obj)) return $obj;
	if ($obj['type'] === 'home') return array('object' => 'home', 'front' => true, 'builder' => 'none', 'editable' => false, 'reason' => 'This home page shows your latest posts, so it has no page text to edit.', 'blocks' => array(), 'kept' => 0, 'hash' => '');
	$id = $obj['id'];
	if (!current_user_can('edit_post', $id)) return new WP_Error('dbs_seo_forbidden', 'This login cannot edit that page.', array('status' => 403));
	$post = get_post($id);
	$front = get_option('show_on_front') === 'page' && (int) get_option('page_on_front') === (int) $id;
	$builder = dbs_seo_page_builder($id);
	$out = array(); $kept = 0; $reason = '';
	if ($builder === 'Elementor') {
		$raw = (string) get_post_meta($id, '_elementor_data', true);
		$data = json_decode($raw, true);
		if (is_array($data)) dbs_seo_elementor_text($data, $out, $kept); else $reason = 'The Elementor layout of this page could not be read.';
		$hash = md5($raw); $kind = 'elementor';
	} elseif ($builder) {
		$reason = 'This page is built with ' . $builder . '. Its text lives inside ' . $builder . ', so update it there.';
		$hash = ''; $kind = strtolower(str_replace(' ', '-', $builder));
	} else {
		$content = (string) $post->post_content;
		$hash = md5($content);
		if (strpos($content, '<!-- wp:') !== false) { $kind = 'gutenberg'; dbs_seo_gb_collect(parse_blocks($content), '', $out, $kept); }
		else {
			$kind = 'classic';
			if (stripos($content, '<p') === false && function_exists('wpautop')) $content = wpautop($content);
			foreach (dbs_seo_classic_matches($content) as $n => $x) {
				$row = array('id' => 'c:' . $n, 'kind' => $x['tag'] === 'p' ? 'paragraph' : ($x['tag'] === 'li' ? 'item' : 'heading'), 'html' => trim($x['inner']), 'text' => dbs_seo_text($x['inner']));
				if ($row['kind'] === 'heading') $row['level'] = (int) substr($x['tag'], 1);
				$out[] = $row;
			}
			$kept = preg_match_all('#<(img|figure|iframe|form|table|blockquote)\b|\[[a-z][\w-]*#i', $content);
		}
	}
	if (!$reason && !$out) $reason = 'No editable text was found on this page. Its text may come from the theme or a template.';
	return array('object' => $post->post_type, 'id' => $id, 'front' => $front, 'title' => $post->post_title, 'builder' => $kind, 'editable' => !$reason, 'reason' => $reason, 'hash' => $hash, 'blocks' => $out, 'kept' => (int) $kept, 'canInsert' => $kind === 'gutenberg' || $kind === 'classic');
}

/** New section markup in the page's own format (heading + paragraphs / list). */
function dbs_seo_section_markup($items, $gutenberg) {
	$html = '';
	foreach ((array) $items as $it) {
		$kind = isset($it['kind']) ? $it['kind'] : 'paragraph';
		$inner = wp_kses(isset($it['html']) ? (string) $it['html'] : '', dbs_seo_inline_tags());
		if (dbs_seo_text($inner) === '') continue;
		if ($kind === 'heading') {
			$lv = isset($it['level']) ? max(2, min(4, (int) $it['level'])) : 2;
			$h = '<h' . $lv . ($gutenberg ? ' class="wp-block-heading"' : '') . '>' . $inner . '</h' . $lv . '>';
			$html .= $gutenberg ? '<!-- wp:heading' . ($lv !== 2 ? ' {"level":' . $lv . '}' : '') . " -->\n" . $h . "\n<!-- /wp:heading -->\n\n" : $h . "\n\n";
		} else {
			$html .= $gutenberg ? "<!-- wp:paragraph -->\n<p>" . $inner . "</p>\n<!-- /wp:paragraph -->\n\n" : '<p>' . $inner . "</p>\n\n";
		}
	}
	return $html;
}

function &dbs_seo_gb_node(&$blocks, $path) {
	$parts = explode('.', $path);
	$node = &$blocks[(int) array_shift($parts)];
	foreach ($parts as $k) $node = &$node['innerBlocks'][(int) $k];
	return $node;
}

/**
 * field "content_blocks": value is JSON.
 *   Edit:    {"hash": "...", "edits": [{"id": "b:3", "html": "New words"}], "insert": {"after": "b:5", "items": [{"kind": "heading", "html": "..."}, ...]}}
 *   Restore: {"restore": "<exact earlier content>", "kind": "post_content"|"elementor", "hash": "<hash after our change>"}
 * @return array|WP_Error
 */
function dbs_seo_apply_blocks($id, $value) {
	$v = json_decode($value, true);
	if (!is_array($v)) return new WP_Error('dbs_seo_value', 'The text changes could not be read.', array('status' => 400));
	$builder = dbs_seo_page_builder($id);
	$isEl = $builder === 'Elementor';
	if ($builder && !$isEl) return new WP_Error('dbs_seo_builder', 'This page is built with ' . $builder . '. Update its text in ' . $builder . '.', array('status' => 409));
	$post = get_post($id);
	$current = $isEl ? (string) get_post_meta($id, '_elementor_data', true) : (string) $post->post_content;

	if (isset($v['restore'])) { // rollback: put the exact earlier content back, unless someone edited the page since
		if (!empty($v['hash']) && $v['hash'] !== md5($current) && empty($v['force'])) return new WP_Error('dbs_seo_changed', 'This page was edited after the change went live, so undoing it would also wipe those later edits. Restore it from the WordPress revisions instead.', array('status' => 409));
		$kind = isset($v['kind']) ? $v['kind'] : 'post_content';
		if ($kind === 'elementor') { update_post_meta($id, '_elementor_data', wp_slash((string) $v['restore'])); dbs_seo_elementor_flush($id); }
		else { $r = wp_update_post(wp_slash(array('ID' => $id, 'post_content' => (string) $v['restore'])), true); if (is_wp_error($r)) return $r; }
		return array('before' => $current, 'restore' => array('kind' => $kind, 'hash' => md5((string) $v['restore'])));
	}

	if (empty($v['hash']) || $v['hash'] !== md5($current)) return new WP_Error('dbs_seo_changed', 'This page changed after the draft was written. Run the content refresh again so it edits the current version.', array('status' => 409));
	$edits = array();
	foreach ((array) (isset($v['edits']) ? $v['edits'] : array()) as $e) {
		if (empty($e['id']) || !isset($e['html'])) continue;
		$html = wp_kses((string) $e['html'], dbs_seo_inline_tags($isEl && strpos($e['id'], 'e:') === 0));
		if (dbs_seo_text($html) === '') return new WP_Error('dbs_seo_value', 'A text block would become empty (' . $e['id'] . ').', array('status' => 400));
		$edits[(string) $e['id']] = $html;
	}
	$insert = isset($v['insert']) && is_array($v['insert']) && !empty($v['insert']['items']) ? $v['insert'] : null;
	if (!$edits && !$insert) return new WP_Error('dbs_seo_value', 'No text changes were sent.', array('status' => 400));
	$done = array();

	if ($isEl) {
		if ($insert) return new WP_Error('dbs_seo_builder', 'New sections cannot be added to an Elementor page automatically. Add them in Elementor.', array('status' => 409));
		$data = json_decode($current, true);
		if (!is_array($data)) return new WP_Error('dbs_seo_elementor', 'The Elementor layout of this page could not be read.', array('status' => 409));
		$walk = function (&$els) use (&$walk, &$edits, &$done) {
			foreach ($els as &$el) {
				if (!is_array($el)) continue;
				$key = isset($el['id']) ? 'e:' . $el['id'] : '';
				if ($key && isset($edits[$key]) && isset($el['widgetType'])) {
					$f = $el['widgetType'] === 'heading' ? 'title' : ($el['widgetType'] === 'text-editor' ? 'editor' : '');
					if ($f) { $el['settings'][$f] = $f === 'title' ? wp_kses($edits[$key], dbs_seo_inline_tags()) : $edits[$key]; $done[$key] = true; }
				}
				if (!empty($el['elements'])) $walk($el['elements']);
			}
		};
		$walk($data);
		$missing = array_diff(array_keys($edits), array_keys($done));
		if ($missing) return new WP_Error('dbs_seo_changed', 'Some text blocks were not found on the page (' . implode(', ', $missing) . '). Run the content refresh again.', array('status' => 409));
		$new = wp_json_encode($data);
		update_post_meta($id, '_elementor_data', wp_slash($new));
		dbs_seo_elementor_flush($id);
		return array('before' => $current, 'restore' => array('kind' => 'elementor', 'hash' => md5($new)), 'changed' => count($done));
	}

	if (strpos($current, '<!-- wp:') !== false) {
		$blocks = parse_blocks($current);
		foreach ($edits as $key => $html) {
			if (!preg_match('/^b:(\d+(?:\.\d+)*)(?:#(\d+))?$/', $key, $m)) return new WP_Error('dbs_seo_value', 'Unknown text block ' . $key . '.', array('status' => 400));
			$node = &dbs_seo_gb_node($blocks, $m[1]);
			if (!is_array($node) || !empty($node['innerBlocks']) || !isset($node['innerHTML'])) { unset($node); return new WP_Error('dbs_seo_changed', 'Text block ' . $key . ' was not found. Run the content refresh again.', array('status' => 409)); }
			if (isset($m[2])) {
				$n = -1; $want = (int) $m[2];
				$new = preg_replace_callback('#(<li\b[^>]*>)([\s\S]*?)(</li>)#i', function ($x) use (&$n, $want, $html) { $n++; return $n === $want ? $x[1] . $html . $x[3] : $x[0]; }, $node['innerHTML']);
			} else {
				$tag = $node['blockName'] === 'core/paragraph' ? 'p' : ($node['blockName'] === 'core/heading' ? 'h[1-6]' : ($node['blockName'] === 'core/list-item' ? 'li' : ''));
				$new = $tag ? preg_replace('#^(\s*<(' . $tag . ')\b[^>]*>)[\s\S]*(</\2>\s*)$#i', '${1}' . str_replace(array('\\', '$'), array('\\\\', '\\$'), $html) . '${3}', $node['innerHTML'], 1, $cnt) : null;
				if (!$tag || !$cnt) { unset($node); return new WP_Error('dbs_seo_changed', 'Text block ' . $key . ' is not a heading, paragraph or list item.', array('status' => 409)); }
			}
			$node['innerHTML'] = $new;
			$node['innerContent'] = array($new);
			unset($node);
			$done[$key] = true;
		}
		if ($insert) {
			$top = isset($insert['after']) && preg_match('/^b:(\d+)/', (string) $insert['after'], $m) ? (int) $m[1] : count($blocks) - 1;
			$extra = parse_blocks(dbs_seo_section_markup($insert['items'], true));
			array_splice($blocks, $top + 1, 0, array_merge(array(array('blockName' => null, 'attrs' => array(), 'innerBlocks' => array(), 'innerHTML' => "\n\n", 'innerContent' => array("\n\n"))), $extra));
		}
		$content = serialize_blocks($blocks);
	} else {
		$base = stripos($current, '<p') === false && function_exists('wpautop') ? wpautop($current) : $current;
		$found = dbs_seo_classic_matches($base);
		$content = $base;
		$ins = null;
		if ($insert && isset($insert['after']) && preg_match('/^c:(\d+)$/', (string) $insert['after'], $m) && isset($found[(int) $m[1]])) $ins = (int) $m[1];
		for ($n = count($found) - 1; $n >= 0; $n--) { // from the end, so earlier offsets stay valid
			$x = $found[$n];
			if ($ins === $n) { $close = strpos($content, '</' . $x['tag'] . '>', $x['start'] + $x['len']); $at = $close + strlen('</' . $x['tag'] . '>'); $content = substr($content, 0, $at) . "\n\n" . dbs_seo_section_markup($insert['items'], false) . substr($content, $at); }
			if (isset($edits['c:' . $n])) { $content = substr($content, 0, $x['start']) . $edits['c:' . $n] . substr($content, $x['start'] + $x['len']); $done['c:' . $n] = true; }
		}
		if ($insert && $ins === null) $content = rtrim($content) . "\n\n" . dbs_seo_section_markup($insert['items'], false);
	}
	$missing = array_diff(array_keys($edits), array_keys($done));
	if ($missing) return new WP_Error('dbs_seo_changed', 'Some text blocks were not found on the page (' . implode(', ', $missing) . '). Run the content refresh again.', array('status' => 409));
	$r = wp_update_post(wp_slash(array('ID' => $id, 'post_content' => $content)), true); // WordPress also keeps a revision
	if (is_wp_error($r)) return $r;
	$saved = (string) get_post($id)->post_content;
	return array('before' => $current, 'restore' => array('kind' => 'post_content', 'hash' => md5($saved)), 'changed' => count($done));
}

function dbs_seo_elementor_flush($id) {
	delete_post_meta($id, '_elementor_css');
	delete_post_meta($id, '_elementor_element_cache');
	if (class_exists('\\Elementor\\Plugin') && isset(\Elementor\Plugin::$instance->files_manager)) \Elementor\Plugin::$instance->files_manager->clear_cache();
}

/** True when the post content holds more than plain text (images, buttons, columns, embeds, shortcodes). */
function dbs_seo_has_layout($content) {
	return (bool) preg_match('#<(img|iframe|form|figure|video|table|button)\b|<!-- wp:(?!paragraph\b|heading\b|list\b|list-item\b|freeform\b)[a-z]|\[[a-z][\w-]*[\s\]/]#i', (string) $content);
}

/* ─── Automatic updates from DBS Marketing Hub ───────────────────────
 * WordPress checks for plugin updates twice a day. This plugin tells WordPress about new versions published by
 * the app and opts itself into WordPress's automatic background updates, so client sites stay current. */

function dbs_seo_update_url() {
	// Fixed at download time; it cannot be changed from the site or over the REST API.
	return preg_match('#^https://#i', DBS_SEO_UPDATE_URL) && strlen((string) base64_decode(DBS_SEO_UPDATE_KEY, true)) === 32 ? DBS_SEO_UPDATE_URL : '';
}

function dbs_seo_host($u) { return strtolower((string) wp_parse_url($u, PHP_URL_HOST)); }

/** The signed message for one release: plugin, version and the SHA-256 of the exact zip. */
function dbs_seo_release_message($info) { return "dbs-seo-connector\n" . $info['version'] . "\n" . strtolower($info['sha256']); }

/** Latest release info from the app (cached for 6 hours). */
function dbs_seo_release($fresh = false) {
	$url = dbs_seo_update_url();
	if ($url === '') return null;
	$cached = $fresh ? false : get_transient('dbs_seo_release');
	if (is_array($cached)) return $cached;
	$res = wp_remote_get($url, array('timeout' => 10, 'headers' => array('Accept' => 'application/json')));
	if (is_wp_error($res) || (int) wp_remote_retrieve_response_code($res) !== 200) return null;
	$info = json_decode(wp_remote_retrieve_body($res), true);
	if (!is_array($info) || empty($info['version']) || empty($info['download_url']) || empty($info['sha256']) || empty($info['signature'])) return null;
	// The package must come from the same https host as the update address, and the release must be signed by the pinned key.
	if (!preg_match('#^https://#i', $info['download_url']) || dbs_seo_host($info['download_url']) !== dbs_seo_host($url)) return null;
	if (!preg_match('/^[0-9]+\.[0-9]+\.[0-9]+$/', (string) $info['version']) || !preg_match('/^[a-f0-9]{64}$/i', (string) $info['sha256'])) return null;
	if (!dbs_seo_signature_ok($info)) return null;
	set_transient('dbs_seo_release', $info, 6 * HOUR_IN_SECONDS);
	return $info;
}

function dbs_seo_signature_ok($info) {
	$sig = base64_decode((string) $info['signature'], true);
	$key = base64_decode(DBS_SEO_UPDATE_KEY, true);
	if (!function_exists('sodium_crypto_sign_verify_detached') || strlen((string) $sig) !== 64 || strlen((string) $key) !== 32) return false;
	try { return sodium_crypto_sign_verify_detached($sig, dbs_seo_release_message($info), $key); } catch (\Throwable $e) { return false; }
}

function dbs_seo_basename() { return plugin_basename(__FILE__); }

/**
 * Before WordPress installs our update, download the zip ourselves and check it byte for byte against the signed
 * SHA-256. Anything else (a swapped file, a tampered download, a different server) is refused and nothing is installed.
 */
add_filter('upgrader_pre_download', function ($reply, $package, $upgrader = null, $hook_extra = array()) {
	$info = dbs_seo_release();
	$ours = (isset($hook_extra['plugin']) && $hook_extra['plugin'] === dbs_seo_basename()) || ($info && $package === $info['download_url']);
	if (!$ours) return $reply;
	if (!$info || $package !== $info['download_url']) return new WP_Error('dbs_seo_update', 'DBS SEO Connector: update refused (unknown package).');
	if (!function_exists('download_url')) require_once ABSPATH . 'wp-admin/includes/file.php';
	$file = download_url($package, 60);
	if (is_wp_error($file)) return $file;
	if (!hash_equals(strtolower($info['sha256']), (string) hash_file('sha256', $file))) {
		@unlink($file);
		return new WP_Error('dbs_seo_update', 'DBS SEO Connector: update refused (file does not match its signature).');
	}
	return $file;
}, 10, 4);

add_filter('pre_set_site_transient_update_plugins', function ($transient) {
	if (!is_object($transient)) return $transient;
	$info = dbs_seo_release();
	if (!$info) return $transient;
	$item = (object) array('id' => 'dbs-seo-connector', 'slug' => 'dbs-seo-connector', 'plugin' => dbs_seo_basename(), 'new_version' => $info['version'], 'url' => isset($info['homepage']) ? $info['homepage'] : '', 'package' => $info['download_url'], 'requires' => isset($info['requires']) ? $info['requires'] : '', 'requires_php' => isset($info['requires_php']) ? $info['requires_php'] : '', 'tested' => isset($info['tested']) ? $info['tested'] : '');
	if (version_compare($info['version'], DBS_SEO_VERSION, '>')) $transient->response[dbs_seo_basename()] = $item;
	else $transient->no_update[dbs_seo_basename()] = $item;
	return $transient;
});

add_filter('plugins_api', function ($result, $action, $args) {
	if ($action !== 'plugin_information' || !isset($args->slug) || $args->slug !== 'dbs-seo-connector') return $result;
	$info = dbs_seo_release();
	if (!$info) return $result;
	return (object) array('name' => 'DBS SEO Connector', 'slug' => 'dbs-seo-connector', 'version' => $info['version'], 'author' => 'Marketing With DBS', 'download_link' => $info['download_url'], 'requires' => isset($info['requires']) ? $info['requires'] : '', 'requires_php' => isset($info['requires_php']) ? $info['requires_php'] : '', 'tested' => isset($info['tested']) ? $info['tested'] : '', 'last_updated' => isset($info['last_updated']) ? $info['last_updated'] : '', 'sections' => isset($info['sections']) && is_array($info['sections']) ? $info['sections'] : array());
}, 10, 3);

// Always take updates of this plugin automatically (WordPress installs them in the background).
add_filter('auto_update_plugin', function ($update, $item) {
	return (isset($item->plugin) && $item->plugin === dbs_seo_basename()) || (isset($item->slug) && $item->slug === 'dbs-seo-connector') ? true : $update;
}, 10, 2);

/** REST: the app asks for an update now. Refreshes the release info and starts WordPress's background updater. */
function dbs_seo_request_update(WP_REST_Request $req) {
	if (dbs_seo_update_url() === '') return new WP_Error('dbs_seo_update', 'This copy of the plugin has no signed update source. Download it again from DBS Marketing Hub and upload it once.', array('status' => 409));
	delete_transient('dbs_seo_release');
	$info = dbs_seo_release(true);
	if (!$info) return new WP_Error('dbs_seo_update', 'The update information could not be loaded from DBS Marketing Hub.', array('status' => 502));
	$newer = version_compare($info['version'], DBS_SEO_VERSION, '>');
	$blocked = (defined('DISALLOW_FILE_MODS') && DISALLOW_FILE_MODS) || (defined('AUTOMATIC_UPDATER_DISABLED') && AUTOMATIC_UPDATER_DISABLED);
	if ($newer && !$blocked) {
		delete_site_transient('update_plugins');
		if (function_exists('wp_update_plugins')) wp_update_plugins();
		// Runs WordPress's own background updater (same as its twice-daily check), which keeps the plugin active.
		if (!wp_next_scheduled('wp_maybe_auto_update')) wp_schedule_single_event(time(), 'wp_maybe_auto_update');
		if (function_exists('spawn_cron')) spawn_cron();
	}
	return array('version' => DBS_SEO_VERSION, 'latest' => $info['version'], 'updating' => $newer && !$blocked, 'blocked' => $blocked);
}

/* ─── Missing media: list images whose files are gone, and put a replacement back at the same addresses ─ */

/** Every file an image attachment is served from (main file, original before scaling, each size), with the size it should be. */
function dbs_seo_media_targets($main, $meta) {
	$dir = dirname($main);
	$out = array(array('path' => $main, 'w' => isset($meta['width']) ? (int) $meta['width'] : 0, 'h' => isset($meta['height']) ? (int) $meta['height'] : 0));
	if (!empty($meta['original_image'])) $out[] = array('path' => $dir . '/' . basename($meta['original_image']), 'w' => 0, 'h' => 0);
	if (!empty($meta['sizes']) && is_array($meta['sizes'])) foreach ($meta['sizes'] as $s) {
		if (empty($s['file'])) continue;
		$p = $dir . '/' . basename($s['file']);
		foreach ($out as $o) if ($o['path'] === $p) continue 2;
		$out[] = array('path' => $p, 'w' => (int) $s['width'], 'h' => (int) $s['height']);
	}
	return $out;
}

/** True when $path is a file inside the uploads folder (no "..", no symlink tricks). */
function dbs_seo_inside_uploads($path, $base) {
	$base = rtrim(str_replace('\\', '/', $base), '/') . '/';
	$path = str_replace('\\', '/', $path);
	if (strpos($path, '..') !== false || strpos($path, $base) !== 0) return false;
	$real = realpath(dirname($path));
	$rbase = realpath($base);
	return $real === false || $rbase === false || strpos(rtrim($real, '/') . '/', rtrim($rbase, '/') . '/') === 0;
}

function dbs_seo_missing_media(WP_REST_Request $req) {
	$page = max(1, (int) $req->get_param('page'));
	$ids = get_posts(array('post_type' => 'attachment', 'post_status' => 'inherit', 'post_mime_type' => 'image', 'posts_per_page' => 300, 'paged' => $page, 'fields' => 'ids', 'orderby' => 'ID', 'order' => 'ASC'));
	$items = array();
	foreach ($ids as $id) {
		$main = get_attached_file($id);
		if (!$main) continue;
		$meta = wp_get_attachment_metadata($id);
		$meta = is_array($meta) ? $meta : array();
		$gone = array();
		foreach (dbs_seo_media_targets($main, $meta) as $t) if (!file_exists($t['path'])) $gone[] = basename($t['path']);
		if (!$gone) continue;
		$parent = (int) wp_get_post_parent_id($id);
		$items[] = array('id' => (int) $id, 'url' => wp_get_attachment_url($id), 'file' => basename($main), 'width' => isset($meta['width']) ? (int) $meta['width'] : 0, 'height' => isset($meta['height']) ? (int) $meta['height'] : 0,
			'mime' => get_post_mime_type($id), 'missing' => $gone, 'allMissing' => !file_exists($main), 'title' => get_the_title($id), 'alt' => (string) get_post_meta($id, '_wp_attachment_image_alt', true),
			'post' => $parent ? array('id' => $parent, 'title' => get_the_title($parent), 'url' => get_permalink($parent)) : null);
	}
	$used = dbs_seo_media_usage($items);
	foreach ($items as &$it) {
		$pids = isset($used[$it['id']]) ? $used[$it['id']] : array();
		$it['uses'] = count($pids);
		$it['pages'] = array();
		foreach (array_slice($pids, 0, 5) as $pid) $it['pages'][] = array('id' => $pid, 'title' => get_the_title($pid), 'url' => get_permalink($pid));
	}
	unset($it);
	return array('items' => $items, 'page' => $page, 'more' => count($ids) === 300);
}

/** File name without extension and WordPress's -scaled / -rotated suffix: the part every size of the image shares. */
function dbs_seo_media_stem($file) {
	return preg_replace('/-(?:scaled|rotated)$/i', '', pathinfo((string) $file, PATHINFO_FILENAME));
}

/** True when $text shows the image: its wp-image-ID class, or its file name at any size (also inside escaped JSON). */
function dbs_seo_media_in_text($text, $id, $stem) {
	if (preg_match('/wp-image-' . (int) $id . '(?!\d)/', $text)) return true;
	return $stem !== '' && (bool) preg_match('/(?<![A-Za-z0-9_-])' . preg_quote($stem, '/') . '(?:-(?:scaled|rotated|\d+x\d+))*\.(?:jpe?g|png|gif|webp|avif)/i', $text);
}

/**
 * Published posts, pages and products that show each image: as featured image, in a product gallery, or in the
 * content or Elementor data. Returns array(attachment id => post ids, parent first). Read-only.
 */
function dbs_seo_media_usage($items) {
	global $wpdb;
	if (!$items) return array();
	$out = array();
	$stems = array();
	foreach ($items as $it) {
		$out[$it['id']] = !empty($it['post']) && get_post_status($it['post']['id']) === 'publish' ? array((int) $it['post']['id']) : array();
		$stems[$it['id']] = dbs_seo_media_stem($it['file']);
	}
	$add = function ($aid, $pid) use (&$out) { if (!in_array((int) $pid, $out[$aid], true)) $out[$aid][] = (int) $pid; };
	$skip = "('revision', 'attachment', 'nav_menu_item', 'customize_changeset', 'oembed_cache', 'wp_global_styles', 'wp_navigation')";
	$ids = array_keys($out);
	$in = implode(',', array_map('intval', $ids));

	// Featured images.
	foreach ((array) $wpdb->get_results("SELECT m.post_id, m.meta_value FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE m.meta_key = '_thumbnail_id' AND m.meta_value IN ($in) AND p.post_status = 'publish' AND p.post_type NOT IN $skip") as $r) {
		if (isset($out[(int) $r->meta_value])) $add((int) $r->meta_value, $r->post_id);
	}
	// WooCommerce product galleries ("12,34,56").
	foreach ((array) $wpdb->get_results("SELECT m.post_id, m.meta_value FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE m.meta_key = '_product_image_gallery' AND m.meta_value <> '' AND p.post_status = 'publish'") as $r) {
		foreach (array_map('intval', explode(',', (string) $r->meta_value)) as $aid) if (isset($out[$aid])) $add($aid, $r->post_id);
	}
	// Content and Elementor data: one pass over each table, then exact matching here.
	$likes = array();
	$args = array();
	foreach ($stems as $aid => $stem) {
		$likes[] = 'X LIKE %s';
		$args[] = '%' . $wpdb->esc_like('wp-image-' . $aid) . '%';
		if (strlen($stem) >= 3) { $likes[] = 'X LIKE %s'; $args[] = '%' . $wpdb->esc_like($stem) . '%'; }
	}
	$where = '(' . implode(' OR ', $likes) . ')';
	$sources = array(
		"SELECT ID AS pid, post_content AS body FROM {$wpdb->posts} WHERE post_status = 'publish' AND post_type NOT IN $skip AND " . str_replace('X LIKE', 'post_content LIKE', $where),
		"SELECT m.post_id AS pid, m.meta_value AS body FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE m.meta_key = '_elementor_data' AND p.post_status = 'publish' AND p.post_type NOT IN $skip AND " . str_replace('X LIKE', 'm.meta_value LIKE', $where),
	);
	foreach ($sources as $sql) {
		foreach ((array) $wpdb->get_results($wpdb->prepare($sql, $args)) as $r) {
			foreach ($stems as $aid => $stem) if (dbs_seo_media_in_text((string) $r->body, $aid, $stem)) $add($aid, $r->pid);
		}
	}
	return $out;
}

/**
 * Restores a missing image from an uploaded replacement: the file is written back under each missing name the
 * attachment had, resized and cropped to that file's old size, so every post that used it shows it again unchanged.
 * Only missing files are written; an existing file is never overwritten.
 */
/** Writes $source under every missing file of the attachment, at that file's size. Returns array(restored, errors). */
function dbs_seo_restore_files($source, $main, $meta, $basedir) {
	$restored = array(); $errors = array();
	$mime = array('jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'gif' => 'image/gif');
	foreach (dbs_seo_media_targets($main, $meta) as $t) {
		if (file_exists($t['path'])) continue;
		if (!dbs_seo_inside_uploads($t['path'], $basedir)) { $errors[] = basename($t['path']) . ': outside uploads'; continue; }
		$ext = strtolower(pathinfo($t['path'], PATHINFO_EXTENSION));
		if (!isset($mime[$ext])) { $errors[] = basename($t['path']) . ': unsupported file type'; continue; }
		$ed = wp_get_image_editor($source);
		if (is_wp_error($ed)) return new WP_Error('dbs_seo_editor', 'WordPress has no image library (GD or Imagick) to resize images.', array('status' => 500));
		if ($t['w'] && $t['h']) { $r = $ed->resize($t['w'], $t['h'], true); if (is_wp_error($r)) $ed->resize($t['w'], $t['h'], false); }
		wp_mkdir_p(dirname($t['path']));
		$saved = $ed->save($t['path'], $mime[$ext]);
		if (is_wp_error($saved)) $errors[] = basename($t['path']) . ': ' . $saved->get_error_message();
		else $restored[] = basename($t['path']);
	}
	return array($restored, $errors);
}

function dbs_seo_replace_media(WP_REST_Request $req) {
	$id = (int) $req->get_param('id');
	if (!$id || get_post_type($id) !== 'attachment' || strpos((string) get_post_mime_type($id), 'image/') !== 0) return new WP_Error('dbs_seo_not_found', 'That image is not in the media library.', array('status' => 404));
	if (!current_user_can('edit_post', $id)) return new WP_Error('dbs_seo_forbidden', 'This login cannot edit that image.', array('status' => 403));
	$files = $req->get_file_params();
	$f = isset($files['file']) ? $files['file'] : null;
	if (!$f || !empty($f['error']) || empty($f['tmp_name']) || !is_uploaded_file($f['tmp_name'])) return new WP_Error('dbs_seo_upload', 'No image was uploaded.', array('status' => 400));
	if ($f['size'] > 15 * 1024 * 1024) return new WP_Error('dbs_seo_upload', 'The image is larger than 15 MB.', array('status' => 400));
	$info = @getimagesize($f['tmp_name']);
	if (!$info || !in_array($info['mime'], array('image/jpeg', 'image/png', 'image/webp', 'image/gif'), true)) return new WP_Error('dbs_seo_upload', 'Upload a JPEG, PNG, WebP or GIF image.', array('status' => 400));
	$main = get_attached_file($id);
	$up = wp_upload_dir();
	if (!$main || !dbs_seo_inside_uploads($main, $up['basedir'])) return new WP_Error('dbs_seo_path', 'That image is not stored in the uploads folder.', array('status' => 400));
	$meta = wp_get_attachment_metadata($id);
	$res = dbs_seo_restore_files($f['tmp_name'], $main, is_array($meta) ? $meta : array(), $up['basedir']);
	if (is_wp_error($res)) return $res;
	list($restored, $errors) = $res;
	if (!$restored && $errors) return new WP_Error('dbs_seo_save', 'The image could not be saved: ' . implode('; ', $errors), array('status' => 500));
	if (function_exists('clean_attachment_cache')) clean_attachment_cache($id);
	return array('id' => $id, 'restored' => $restored, 'errors' => $errors, 'url' => wp_get_attachment_url($id));
}

/* ─── REST API (authenticated with a WordPress Application Password) ─ */

add_action('rest_api_init', function () {
	register_rest_route('dbs-seo/v1', '/status', array(
		'methods' => 'GET',
		'permission_callback' => function () { return current_user_can('edit_posts'); },
		'callback' => function () {
			return array('plugin' => 'dbs-seo-connector', 'version' => DBS_SEO_VERSION, 'fields' => array('title', 'meta', 'h1', 'alt', 'canonical', 'noindex', 'schema', 'og_title', 'og_description', 'redirect', 'content', 'content_blocks', 'structure', 'media', 'site_file'), 'engine' => dbs_seo_engine(), 'wordpress' => get_bloginfo('version'), 'home' => home_url('/'), 'admin' => current_user_can('manage_options'), 'redirects' => count(dbs_seo_redirects()), 'updates' => dbs_seo_update_url() !== '', 'canUpdate' => current_user_can('update_plugins'));
		},
	));
	register_rest_route('dbs-seo/v1', '/update', array(
		'methods' => 'POST',
		'permission_callback' => function () { return current_user_can('update_plugins'); },
		'callback' => 'dbs_seo_request_update',
	));
	register_rest_route('dbs-seo/v1', '/structure', array(
		'methods' => 'GET',
		'permission_callback' => function () { return current_user_can('edit_posts'); },
		'callback' => function (WP_REST_Request $req) { return dbs_seo_structure_of((string) $req->get_param('url')); },
		'args' => array('url' => array('required' => true, 'type' => 'string')),
	));
	register_rest_route('dbs-seo/v1', '/apply', array(
		'methods' => 'POST',
		'permission_callback' => function () { return current_user_can('edit_posts'); },
		'callback' => 'dbs_seo_apply',
		'args' => array(
			'url' => array('required' => true, 'type' => 'string'),
			'field' => array('required' => true, 'type' => 'string', 'enum' => array('title', 'meta', 'h1', 'alt', 'canonical', 'noindex', 'schema', 'og_title', 'og_description', 'redirect', 'content', 'content_blocks')),
			'value' => array('required' => true, 'type' => 'string'),
			'target' => array('required' => false, 'type' => 'object'),
		),
	));
	register_rest_route('dbs-seo/v1', '/missing-media', array(
		'methods' => 'GET',
		'permission_callback' => function () { return current_user_can('upload_files'); },
		'callback' => 'dbs_seo_missing_media',
		'args' => array('page' => array('required' => false, 'type' => 'integer')),
	));
	register_rest_route('dbs-seo/v1', '/replace-media', array(
		'methods' => 'POST',
		'permission_callback' => function () { return current_user_can('upload_files'); },
		'callback' => 'dbs_seo_replace_media',
		'args' => array('id' => array('required' => true, 'type' => 'integer')),
	));
});

/* ─── Site files: /llms.txt and the IndexNow key file, published from the Hub after approval ─ */

function dbs_seo_site_file_ok($path) { return $path === '/llms.txt' || (bool) preg_match('#^/[a-f0-9]{32}\.txt$#', $path); }
function dbs_seo_site_files() { $f = get_option('dbs_seo_site_files', array()); return is_array($f) ? $f : array(); }

// Runs before WordPress (or an SEO plugin) answers the request, so the approved file replaces a generated one.
add_action('parse_request', function () {
	$files = dbs_seo_site_files();
	if (!$files || is_admin()) return;
	$path = strtok(isset($_SERVER['REQUEST_URI']) ? wp_unslash($_SERVER['REQUEST_URI']) : '/', '?');
	$home = wp_parse_url(home_url('/'), PHP_URL_PATH);
	if ($home && $home !== '/' && strpos($path, rtrim($home, '/')) === 0) $path = substr($path, strlen(rtrim($home, '/')));
	if (!dbs_seo_site_file_ok($path) || !isset($files[$path])) return;
	status_header(200);
	header('Content-Type: text/plain; charset=utf-8');
	header('X-Robots-Tag: noindex');
	echo $files[$path]; // plain text, served as text/plain
	exit;
}, 0);

/* ─── Front end: redirects, schema and (with no SEO plugin) head tags ─ */

add_action('template_redirect', function () {
	$all = dbs_seo_redirects();
	// Only redirect addresses that no longer exist, so a live page is never sent away by a stored redirect.
	if (!$all || is_admin() || !is_404()) return;
	$path = dbs_seo_path('http://localhost' . (isset($_SERVER['REQUEST_URI']) ? wp_unslash($_SERVER['REQUEST_URI']) : '/'));
	if (isset($all[$path]['to']) && dbs_seo_same_site($all[$path]['to'])) { wp_redirect($all[$path]['to'], 301, 'DBS SEO'); exit; }
}, 0);

function dbs_seo_current_id() { return is_singular() ? (int) get_queried_object_id() : ((is_front_page() && get_option('show_on_front') === 'page') ? (int) get_option('page_on_front') : 0); }

add_action('wp_head', function () {
	$id = dbs_seo_current_id();
	$schema = $id ? get_post_meta($id, '_dbs_seo_schema', true) : ((is_front_page() || is_home()) ? get_option('dbs_seo_home_schema', '') : '');
	if ($schema) echo "<script type=\"application/ld+json\" class=\"dbs-seo-schema\">" . $schema . "</script>\n"; // stored re-encoded with JSON_HEX_TAG
	if (dbs_seo_engine() !== 'none' || !$id) return;
	$meta = get_post_meta($id, '_dbs_seo_meta', true);
	if ($meta) echo '<meta name="description" content="' . esc_attr($meta) . "\" />\n";
	$ogt = get_post_meta($id, '_dbs_seo_og_title', true);
	if ($ogt) echo '<meta property="og:title" content="' . esc_attr($ogt) . "\" />\n";
	$ogd = get_post_meta($id, '_dbs_seo_og_description', true);
	if ($ogd) echo '<meta property="og:description" content="' . esc_attr($ogd) . "\" />\n";
}, 1);

add_filter('pre_get_document_title', function ($t) {
	if (dbs_seo_engine() !== 'none') return $t;
	$id = dbs_seo_current_id();
	$v = $id ? get_post_meta($id, '_dbs_seo_title', true) : '';
	return $v ? $v : $t;
}, 20);

add_filter('get_canonical_url', function ($u, $post) {
	if (dbs_seo_engine() !== 'none' || !$post) return $u;
	$v = get_post_meta($post->ID, '_dbs_seo_canonical', true);
	return $v ? $v : $u;
}, 20, 2);

add_filter('wp_robots', function ($r) {
	if (dbs_seo_engine() !== 'none') return $r;
	$id = dbs_seo_current_id();
	if ($id && get_post_meta($id, '_dbs_seo_noindex', true) === '1') { $r['noindex'] = true; unset($r['index']); }
	return $r;
});

/* ─── Settings screen: shows the connection status ───────────────── */

add_action('admin_menu', function () {
	add_options_page('DBS SEO Connector', 'DBS SEO', 'manage_options', 'dbs-seo-connector', function () {
		$engine = dbs_seo_engine();
		$names = array('yoast' => 'Yoast SEO', 'rankmath' => 'Rank Math', 'seopress' => 'SEOPress', 'none' => 'No SEO plugin (DBS SEO outputs the tags itself)');
		echo '<div class="wrap"><h1>DBS SEO Connector</h1>';
		echo '<p>Version ' . esc_html(DBS_SEO_VERSION) . '. Fields are written to: <strong>' . esc_html($names[$engine]) . '</strong>.</p>';
		echo '<p>Changes are made only when they are approved in DBS Marketing Hub. Every change records the previous value so it can be rolled back.</p>';
		echo '<h2>Connect</h2><ol><li>Go to <em>Users → Profile → Application Passwords</em> and create one named “DBS Marketing Hub”.</li><li>In Marketing Hub open <em>Clients → Edit → Site connections</em> and enter this site, your username and that password.</li></ol>';
		$r = dbs_seo_redirects();
		echo '<h2>Redirects managed by DBS (' . count($r) . ')</h2>';
		if ($r) { echo '<table class="widefat striped"><thead><tr><th>From</th><th>To</th></tr></thead><tbody>'; foreach ($r as $from => $x) echo '<tr><td><code>' . esc_html($from) . '</code></td><td>' . esc_html($x['to']) . '</td></tr>'; echo '</tbody></table>'; }
		echo '</div>';
	});
});
