<?php
// Runs the update tests against a copy of the plugin with an update address and signing key filled in (as the app does).
$kp = sodium_crypto_sign_keypair();
$GLOBALS['SECRET'] = sodium_crypto_sign_secretkey($kp);
$src = file_get_contents(__DIR__ . '/../dbs-seo-connector/dbs-seo-connector.php');
$src = str_replace("define('DBS_SEO_UPDATE_URL', '');", "define('DBS_SEO_UPDATE_URL', 'https://app.test/api/wp-plugin/update');", $src);
$src = str_replace("define('DBS_SEO_UPDATE_KEY', '');", "define('DBS_SEO_UPDATE_KEY', '" . base64_encode(sodium_crypto_sign_publickey($kp)) . "');", $src);
$GLOBALS['PLUGIN_FILE'] = sys_get_temp_dir() . '/dbs-seo-connector-signed.php';
file_put_contents($GLOBALS['PLUGIN_FILE'], $src);
$GLOBALS['UPDATER_ONLY'] = true;
require __DIR__ . '/stub-test.php';
