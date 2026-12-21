<?php
// Unit test for the DBS SEO Connector with WordPress functions stubbed in memory. Run: php wordpress-plugin/tests/stub-test.php
define('ABSPATH', '/');
$GLOBALS['meta'] = array(); $GLOBALS['opts'] = array(); $GLOBALS['posts'] = array(); $GLOBALS['caps'] = array('edit_posts' => true, 'edit_post' => true, 'manage_options' => true);
$GLOBALS['engine_const'] = getenv('ENGINE') ?: 'none';
if ($GLOBALS['engine_const'] === 'yoast') define('WPSEO_VERSION', '25');
if ($GLOBALS['engine_const'] === 'rankmath') define('RANK_MATH_VERSION', '1');
class WP_Error { public $code; public $message; function __construct($c, $m, $d = null) { $this->code = $c; $this->message = $m; } }
class WP_REST_Request { private $p; function __construct($p) { $this->p = $p; } function get_param($k) { return isset($this->p[$k]) ? $this->p[$k] : null; } }
function is_wp_error($x) { return $x instanceof WP_Error; }
function add_action($tag = '', $cb = null) { if ($tag === 'template_redirect') $GLOBALS['redirect_hook'] = $cb; } function add_filter($tag, $cb, $p = 10, $n = 1) { $GLOBALS['filters'][$tag][] = $cb; } function do_action() {} function register_rest_route() {}
function apply_filters_test($tag, ...$args) { foreach ($GLOBALS['filters'][$tag] ?? array() as $cb) $args[0] = $cb(...$args); return $args[0]; }
define('HOUR_IN_SECONDS', 3600);
function get_transient($k) { return $GLOBALS['transients'][$k] ?? false; } function set_transient($k, $v, $t = 0) { $GLOBALS['transients'][$k] = $v; } function delete_transient($k) { unset($GLOBALS['transients'][$k]); }
function delete_site_transient($k) { $GLOBALS['deleted_site'][] = $k; }
function wp_remote_get($u, $a = array()) { $GLOBALS['fetched'][] = $u; return $GLOBALS['remote'] ?? new WP_Error('x', 'offline'); }
function wp_remote_retrieve_response_code($r) { return $r['code']; } function wp_remote_retrieve_body($r) { return $r['body']; }
function plugin_basename($f) { return 'dbs-seo-connector/dbs-seo-connector.php'; }
function wp_next_scheduled($h) { return false; } function wp_schedule_single_event($t, $h) { $GLOBALS['scheduled'][] = $h; } function spawn_cron() { $GLOBALS['spawned'] = true; }
function home_url($p = '/') { return 'https://www.example.com' . $p; }
function wp_parse_url($u, $c = -1) { return parse_url($u, $c); }
function untrailingslashit($s) { return rtrim($s, '/'); }
function get_option($k, $d = false) { return isset($GLOBALS['opts'][$k]) ? $GLOBALS['opts'][$k] : $d; }
function update_option($k, $v, $a = null) { $GLOBALS['opts'][$k] = $v; return true; }
function delete_option($k) { unset($GLOBALS['opts'][$k]); }
function url_to_postid($u) { return parse_url($u, PHP_URL_PATH) === '/about/' ? 10 : 0; }
function get_post_meta($id, $k, $s = false) { return isset($GLOBALS['meta'][$id][$k]) ? $GLOBALS['meta'][$id][$k] : ''; }
function update_post_meta($id, $k, $v) { $GLOBALS['meta'][$id][$k] = is_string($v) ? stripslashes($v) : $v; }
function delete_post_meta($id, $k) { unset($GLOBALS['meta'][$id][$k]); }
function current_user_can($c) { return !empty($GLOBALS['caps'][$c]); }
function get_post($id) { return isset($GLOBALS['posts'][$id]) ? (object) $GLOBALS['posts'][$id] : null; }
function wp_update_post($a, $e = false) { $a = array_map(function ($v) { return is_string($v) ? stripslashes($v) : $v; }, $a); $GLOBALS['posts'][$a['ID']] = array_merge($GLOBALS['posts'][$a['ID']], $a); return $a['ID']; }
function wp_slash($v) { return is_array($v) ? array_map('wp_slash', $v) : (is_string($v) ? addslashes($v) : $v); }
function sanitize_text_field($s) { return trim(preg_replace('/\s+/', ' ', strip_tags($s))); }
function esc_url_raw($s) { return $s; } function esc_html($s) { return htmlspecialchars($s, ENT_QUOTES); } function esc_attr($s) { return htmlspecialchars($s, ENT_QUOTES); }
function wp_strip_all_tags($s) { return strip_tags($s); } function wp_kses_post($s) { if (strpos($s, '<script') === false) return $s; return preg_replace('#<script[\s\S]*?</script>#i', '', $s); }
function wp_json_encode($d, $f = 0) { return json_encode($d, $f); }
function attachment_url_to_postid($u) { return strpos($u, 'photo.jpg') !== false && strpos($u, '-300x200') === false ? 55 : 0; }
function clean_post_cache() {} function get_permalink($id) { return 'https://www.example.com/about/'; }
function get_bloginfo() { return '6.8'; }
function wp_kses($s, $allowed) { return strip_tags($s, array_keys($allowed)); }
function wpautop($t) { return implode("\n", array_map(function ($c) { return '<p>' . trim($c) . '</p>'; }, preg_split('/\n\s*\n/', trim($t)))); }
require __DIR__ . '/wp/blocks.php';
require $GLOBALS['PLUGIN_FILE'] ?? __DIR__ . '/../dbs-seo-connector/dbs-seo-connector.php';
function download_url($u, $t = 300) { $f = tempnam(sys_get_temp_dir(), 'dbs'); file_put_contents($f, $GLOBALS['package_bytes'][$u] ?? ''); return $f; }

$fails = 0;
if (!empty($GLOBALS['UPDATER_ONLY'])) { require __DIR__ . '/updater-test.php'; exit($fails ? 1 : 0); }
function ok($cond, $msg) { global $fails; echo ($cond ? "ok   " : "FAIL ") . $msg . "\n"; if (!$cond) $fails++; }
function apply($field, $value, $target = array(), $url = 'https://example.com/about/') { return dbs_seo_apply(new WP_REST_Request(array('url' => $url, 'field' => $field, 'value' => $value, 'target' => $target))); }

$GLOBALS['posts'][10] = array('ID' => 10, 'post_title' => 'About', 'post_content' => '<p>Hi</p><img src="https://example.com/wp-content/uploads/photo-300x200.jpg" alt="old">');
$e = $GLOBALS['engine_const'];
$k = dbs_seo_meta_key(dbs_seo_engine(), 'title');
ok(dbs_seo_engine() === $e, "engine detected: $e");

$r = apply('title', 'New title');
ok(!is_wp_error($r) && $r['before'] === '' && get_post_meta(10, $k) === 'New title', 'title written to ' . $k);
$r = apply('title', '');
ok($r['before'] === 'New title' && get_post_meta(10, $k) === '', 'title rollback to empty deletes the override');

// A draft has no public address, so the Hub sends ?p=ID. It must never land on the home page.
$GLOBALS['opts']['show_on_front'] = 'page'; $GLOBALS['opts']['page_on_front'] = 5;
$GLOBALS['posts'][5] = array('ID' => 5, 'post_title' => 'Home', 'post_content' => ''); $GLOBALS['posts'][20] = array('ID' => 20, 'post_title' => 'Draft', 'post_content' => '');
$r = apply('title', 'Draft title', array(), 'https://example.com/?p=20');
ok(!is_wp_error($r) && get_post_meta(20, $k) === 'Draft title' && get_post_meta(5, $k) === '', '?p=ID writes to the draft, not the home page');
ok(dbs_seo_resolve('https://example.com/?page_id=20') === array('type' => 'post', 'id' => 20), '?page_id=ID finds the page');
ok(dbs_seo_resolve('https://example.com/') === array('type' => 'post', 'id' => 5), 'the plain home address still finds the home page');
foreach (array('?p=999', '?p=0', '?p=abc', '?p[]=20', '?p=20&x=1', '?utm_source=x') as $q) { $r = dbs_seo_resolve('https://example.com/' . $q); ok(is_wp_error($r) && $r->code === 'dbs_seo_query', "$q is refused"); }
unset($GLOBALS['opts']['show_on_front'], $GLOBALS['opts']['page_on_front'], $GLOBALS['posts'][5], $GLOBALS['posts'][20]);

$r = apply('noindex', 'noindex');
ok($r['before'] === 'index' && dbs_seo_robots_get($e, 10) === 'noindex', 'noindex set');
apply('noindex', 'index');
ok(dbs_seo_robots_get($e, 10) === 'index', 'noindex rolled back');

$r = apply('h1', 'About Acme');
ok($r['before'] === 'About' && $GLOBALS['posts'][10]['post_title'] === 'About Acme', 'h1 falls back to post title');
$GLOBALS['posts'][10]['post_content'] = '<h1 class="x">Old <b>heading</b></h1>' . $GLOBALS['posts'][10]['post_content'];
$r = apply('h1', 'New & improved');
ok($r['before'] === 'Old heading' && strpos($GLOBALS['posts'][10]['post_content'], '<h1 class="x">New &amp; improved</h1>') === 0, 'h1 in content replaced');

$r = apply('alt', 'Blue bottle', array('src' => 'https://example.com/wp-content/uploads/photo.jpg'));
ok($r['before'] === 'old' && get_post_meta(55, '_wp_attachment_image_alt') === 'Blue bottle' && strpos($GLOBALS['posts'][10]['post_content'], 'alt="Blue bottle"') !== false, 'alt in media library and content');
$r = apply('alt', 'x', array('src' => 'https://example.com/nothere.jpg'));
ok(is_wp_error($r), 'unknown image is refused');

$r = apply('schema', '{"@type":"Organization","name":"</script><script>alert(1)</script>"}');
$s = get_post_meta(10, '_dbs_seo_schema');
ok(!is_wp_error($r) && strpos($s, '</script>') === false && json_decode($s, true)['name'] === '</script><script>alert(1)</script>', 'schema stored without a script break-out');
ok(is_wp_error(apply('schema', '{bad')), 'invalid schema refused');

$r = apply('redirect', 'https://example.com/new/', array('from' => 'https://example.com/old-page/'));
ok(!is_wp_error($r) && get_option('dbs_seo_redirects')['/old-page']['to'] === 'https://example.com/new/', 'redirect saved');
// The stored redirect fires only when WordPress would show a 404; a live page is never sent away.
class DbsRedirected extends Exception {}
if (!function_exists('wp_unslash')) { function wp_unslash($v) { return $v; } }
function is_admin() { return false; } function is_404() { return !empty($GLOBALS['is_404']); }
function wp_redirect($to, $code = 302, $by = '') { throw new DbsRedirected("$code $to"); }
$fire = function ($is404) { $GLOBALS['is_404'] = $is404; $_SERVER['REQUEST_URI'] = '/old-page/'; try { ($GLOBALS['redirect_hook'])(); return null; } catch (DbsRedirected $e) { return $e->getMessage(); } };
ok($fire(true) === '301 https://example.com/new/', 'redirect fires for a missing page');
ok($fire(false) === null, 'redirect does not fire while the page exists');
ok(is_wp_error(apply('redirect', 'https://evil.com/', array('from' => 'https://example.com/x/'))), 'off-site redirect refused');
ok(is_wp_error(apply('redirect', 'https://example.com/', array('from' => 'https://example.com/'))), 'home page redirect refused');
$r = apply('redirect', '', array('from' => 'https://example.com/old-page/'));
ok($r['before'] === 'https://example.com/new/' && !isset(get_option('dbs_seo_redirects')['/old-page']), 'redirect removed on rollback');

// Elementor: the H1 lives in _elementor_data
$GLOBALS['posts'][10]['post_title'] = 'About';
$layout = array(array('id' => 's1', 'elType' => 'container', 'elements' => array(
	array('id' => 'w1', 'elType' => 'widget', 'widgetType' => 'image', 'settings' => array()),
	array('id' => 'w2', 'elType' => 'widget', 'widgetType' => 'heading', 'settings' => array('title' => 'Welcome to <b>Acme</b>', 'typography_font_size' => array('size' => 48))),
	array('id' => 'w3', 'elType' => 'widget', 'widgetType' => 'heading', 'settings' => array('title' => 'Second', 'header_size' => 'h3')),
)));
update_post_meta(10, '_elementor_edit_mode', 'builder');
update_post_meta(10, '_elementor_data', wp_slash(json_encode($layout)));
$contentBefore = $GLOBALS['posts'][10]['post_content'];
$r = apply('h1', 'Plastic-free water for hotels');
$d = json_decode(get_post_meta(10, '_elementor_data'), true);
$w2 = $d[0]['elements'][1]['settings'];
ok(!is_wp_error($r) && $r['before'] === 'Welcome to Acme' && $w2['header_size'] === 'h1' && $w2['title'] === 'Plastic-free water for hotels' && $w2['typography_font_size']['size'] === 48, 'elementor: first heading becomes the H1, styling kept');
ok($r['object']['elementor'] === array('element' => 'w2', 'tag' => 'h2', 'raw' => 'Welcome to <b>Acme</b>') && $GLOBALS['posts'][10]['post_content'] === $contentBefore && $GLOBALS['posts'][10]['post_title'] === 'About', 'elementor: restore info returned, post untouched');
$r2 = apply('h1', 'Better title');
ok(json_decode(get_post_meta(10, '_elementor_data'), true)[0]['elements'][1]['settings']['title'] === 'Better title' && $r2['before'] === 'Plastic-free water for hotels', 'elementor: existing H1 text changed');
apply('h1', 'Welcome to Acme', array('element' => 'w2', 'tag' => 'h2', 'raw' => 'Welcome to <b>Acme</b>'));
$w2 = json_decode(get_post_meta(10, '_elementor_data'), true)[0]['elements'][1]['settings'];
ok($w2['header_size'] === 'h2' && $w2['title'] === 'Welcome to <b>Acme</b>', 'elementor: rollback restores tag, text and formatting');
update_post_meta(10, '_elementor_data', wp_slash(json_encode(array(array('id' => 'a', 'elType' => 'widget', 'widgetType' => 'theme-post-title', 'settings' => array())))));
$r = apply('h1', 'Title via post title widget');
ok(!is_wp_error($r) && $r['before'] === 'About' && $GLOBALS['posts'][10]['post_title'] === 'Title via post title widget', 'elementor: Post Title widget updates the WordPress title');
update_post_meta(10, '_elementor_data', wp_slash(json_encode(array(array('id' => 'b', 'elType' => 'widget', 'widgetType' => 'image')))));
$r = apply('h1', 'x heading');
ok(is_wp_error($r) && strpos($r->message, 'Theme Builder') !== false, 'elementor: no heading widget is refused with a clear reason');
delete_post_meta(10, '_elementor_edit_mode'); delete_post_meta(10, '_elementor_data');
update_post_meta(10, '_et_pb_use_builder', 'on');
ok(is_wp_error(apply('h1', 'x heading')), 'other page builders refuse H1 changes');
delete_post_meta(10, '_et_pb_use_builder');
$GLOBALS['posts'][10]['post_title'] = 'About';

$GLOBALS['caps']['unfiltered_html'] = false;
$old = $GLOBALS['posts'][10]['post_content'];
$r = apply('content', '<h2>New</h2><p>Fresh text</p>');
ok(is_wp_error($r) && $r->code === 'dbs_seo_layout' && $GLOBALS['posts'][10]['post_content'] === $old, 'whole-content replace refused on a page with images');
$GLOBALS['posts'][10]['post_content'] = $old = '<h2>Plain</h2><p>Only words here.</p>';
$r = apply('content', '<h2>New</h2><p>Fresh text</p><script>x()</script>');
ok(!is_wp_error($r) && $r['before'] === $old && $GLOBALS['posts'][10]['post_content'] === '<h2>New</h2><p>Fresh text</p>', 'content replaced (scripts removed for non-admins), old content returned');
apply('content', $old, array('rollback' => true));
ok($GLOBALS['posts'][10]['post_content'] === $old, 'content rolled back');
ok(is_wp_error(apply('content', '<p> </p>')), 'empty content refused');
update_post_meta(10, '_elementor_edit_mode', 'builder');
$r = apply('content', '<p>x</p>');
ok(is_wp_error($r) && strpos($r->message, 'Elementor') !== false, 'page-builder page refused');
delete_post_meta(10, '_elementor_edit_mode');
ok(is_wp_error(apply('title', 'x', array(), 'https://other.com/about/')), 'other site refused');
ok(is_wp_error(apply('title', 'x', array(), 'https://example.com/missing/')), 'unknown page refused');
$GLOBALS['caps']['edit_post'] = false;
ok(is_wp_error(apply('title', 'x')), 'no edit permission refused');
require __DIR__ . '/blocks-test.php';
$GLOBALS['caps']['update_plugins'] = true;
ok(dbs_seo_update_url() === '' && dbs_seo_release() === null && is_wp_error(dbs_seo_request_update(new WP_REST_Request(array()))), 'updates: a copy without the signing key never updates itself');
exit($fails ? 1 : 0);
