<?php
// Automatic updates (plugin 1.4)
ok(dbs_seo_update_url() === '' && dbs_seo_release() === null, 'updates: no update address means no checks');
$GLOBALS['caps']['update_plugins'] = true;
ok(is_wp_error(dbs_seo_request_update(new WP_REST_Request(array('update_url' => 'http://insecure.test/u')))), 'updates: http update address refused');
$GLOBALS['remote'] = array('code' => 200, 'body' => json_encode(array('version' => '9.0.0', 'download_url' => 'https://app.test/api/wp-plugin/download', 'tested' => '6.8')));
$r = dbs_seo_request_update(new WP_REST_Request(array('update_url' => 'https://app.test/api/wp-plugin/update')));
ok(!is_wp_error($r) && $r['latest'] === '9.0.0' && $r['updating'] === true && get_option('dbs_seo_update_url') === 'https://app.test/api/wp-plugin/update', 'updates: app sets the address and starts an update');
ok(in_array('wp_maybe_auto_update', $GLOBALS['scheduled'], true) && !empty($GLOBALS['spawned']), 'updates: WordPress background updater scheduled');
$t = apply_filters_test('pre_set_site_transient_update_plugins', (object) array('response' => array(), 'no_update' => array()));
$item = $t->response['dbs-seo-connector/dbs-seo-connector.php'] ?? null;
ok($item && $item->new_version === '9.0.0' && $item->package === 'https://app.test/api/wp-plugin/download', 'updates: WordPress sees the new version and package');
ok(apply_filters_test('auto_update_plugin', false, (object) array('plugin' => 'dbs-seo-connector/dbs-seo-connector.php')) === true && apply_filters_test('auto_update_plugin', false, (object) array('plugin' => 'other/other.php')) === false, 'updates: only this plugin is auto-updated');
$info = apply_filters_test('plugins_api', false, 'plugin_information', (object) array('slug' => 'dbs-seo-connector'));
ok(is_object($info) && $info->version === '9.0.0', 'updates: plugin details for the update screen');
$GLOBALS['transients'] = array();
$GLOBALS['remote'] = array('code' => 200, 'body' => json_encode(array('version' => DBS_SEO_VERSION, 'download_url' => 'https://app.test/d')));
$t = apply_filters_test('pre_set_site_transient_update_plugins', (object) array('response' => array(), 'no_update' => array()));
ok(empty($t->response) && isset($t->no_update['dbs-seo-connector/dbs-seo-connector.php']), 'updates: no update when already current');
$GLOBALS['transients'] = array();
$GLOBALS['remote'] = array('code' => 200, 'body' => json_encode(array('version' => '9.9.9', 'download_url' => 'http://evil.test/x.zip')));
ok(dbs_seo_release(true) === null, 'updates: non-https package refused');
