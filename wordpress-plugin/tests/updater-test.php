<?php
// Automatic, signed updates (plugin 1.4)
function release($version, $bytes, $url = 'https://app.test/api/wp-plugin/download', $secret = null) {
	$sha = hash('sha256', $bytes);
	$GLOBALS['package_bytes'][$url] = $bytes;
	$sig = sodium_crypto_sign_detached("dbs-seo-connector\n$version\n$sha", $secret ?? $GLOBALS['SECRET']);
	$GLOBALS['remote'] = array('code' => 200, 'body' => json_encode(array('version' => $version, 'download_url' => $url, 'sha256' => $sha, 'signature' => base64_encode($sig))));
	$GLOBALS['transients'] = array();
}
$GLOBALS['caps']['update_plugins'] = true;
release('9.0.0', 'ZIPBYTES');
$r = dbs_seo_request_update(new WP_REST_Request(array()));
ok(!is_wp_error($r) && $r['latest'] === '9.0.0' && $r['updating'] === true, 'updates: app can start an update of a signed release');
ok(in_array('wp_maybe_auto_update', $GLOBALS['scheduled'], true) && !empty($GLOBALS['spawned']), 'updates: WordPress background updater scheduled');
$t = apply_filters_test('pre_set_site_transient_update_plugins', (object) array('response' => array(), 'no_update' => array()));
$item = $t->response['dbs-seo-connector/dbs-seo-connector.php'] ?? null;
ok($item && $item->new_version === '9.0.0' && $item->package === 'https://app.test/api/wp-plugin/download', 'updates: WordPress sees the new version and package');
$file = apply_filters_test('upgrader_pre_download', false, 'https://app.test/api/wp-plugin/download', null, array('plugin' => 'dbs-seo-connector/dbs-seo-connector.php'));
ok(is_string($file) && file_get_contents($file) === 'ZIPBYTES', 'updates: signed package passes the byte check');
$GLOBALS['package_bytes']['https://app.test/api/wp-plugin/download'] = 'TAMPERED';
ok(is_wp_error(apply_filters_test('upgrader_pre_download', false, 'https://app.test/api/wp-plugin/download', null, array('plugin' => 'dbs-seo-connector/dbs-seo-connector.php'))), 'updates: a changed file is refused');
ok(is_wp_error(apply_filters_test('upgrader_pre_download', false, 'https://evil.test/x.zip', null, array('plugin' => 'dbs-seo-connector/dbs-seo-connector.php'))), 'updates: an unknown package for this plugin is refused');
ok(apply_filters_test('upgrader_pre_download', false, 'https://other.test/plugin.zip', null, array('plugin' => 'other/other.php')) === false, 'updates: other plugins are not affected');
ok(apply_filters_test('auto_update_plugin', false, (object) array('plugin' => 'dbs-seo-connector/dbs-seo-connector.php')) === true && apply_filters_test('auto_update_plugin', false, (object) array('plugin' => 'other/other.php')) === false, 'updates: only this plugin is auto-updated');
$other = sodium_crypto_sign_secretkey(sodium_crypto_sign_keypair());
release('9.9.9', 'EVIL', 'https://app.test/api/wp-plugin/download', $other);
ok(dbs_seo_release(true) === null, 'updates: a release signed with another key is refused');
release('9.9.9', 'EVIL', 'https://evil.test/x.zip');
ok(dbs_seo_release(true) === null, 'updates: a package on another host is refused');
release('9.9.9', 'EVIL', 'http://app.test/x.zip');
ok(dbs_seo_release(true) === null, 'updates: a non-https package is refused');
release('9.0.0', 'ZIPBYTES');
$GLOBALS['remote']['body'] = str_replace('"9.0.0"', '"9.5.0"', $GLOBALS['remote']['body']);
ok(dbs_seo_release(true) === null, 'updates: changing the version breaks the signature');
release(DBS_SEO_VERSION, 'SAME');
$t = apply_filters_test('pre_set_site_transient_update_plugins', (object) array('response' => array(), 'no_update' => array()));
ok(empty($t->response), 'updates: no update when already current');
