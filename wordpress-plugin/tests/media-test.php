<?php
// Missing-media restore: file targets, uploads-folder guard and real resizing with GD. Run: php wordpress-plugin/tests/media-test.php
define('ABSPATH', '/');
class WP_Error { public $code; public $message; function __construct($c, $m, $d = null) { $this->code = $c; $this->message = $m; } function get_error_message() { return $this->message; } }
class WP_REST_Request { private $p; function __construct($p = array()) { $this->p = $p; } function get_param($k) { return isset($this->p[$k]) ? $this->p[$k] : null; } }
function is_wp_error($x) { return $x instanceof WP_Error; }
function add_action() {} function add_filter() {} function register_rest_route() {}
define('HOUR_IN_SECONDS', 3600);
function wp_mkdir_p($d) { return is_dir($d) || mkdir($d, 0777, true); }

/** Minimal stand-in for WordPress's GD image editor: crop-resize and save by mime type. */
class Test_Editor {
	private $im;
	function __construct($file) { $this->im = imagecreatefromstring(file_get_contents($file)); }
	function resize($w, $h, $crop) {
		$sw = imagesx($this->im); $sh = imagesy($this->im);
		if ($w > $sw || $h > $sh) return new WP_Error('too_small', 'Could not calculate resized image dimensions');
		$scale = $crop ? max($w / $sw, $h / $sh) : min($w / $sw, $h / $sh);
		$cw = (int) round($w / $scale); $ch = (int) round($h / $scale);
		$dst = imagecreatetruecolor($crop ? $w : (int) round($sw * $scale), $crop ? $h : (int) round($sh * $scale));
		imagecopyresampled($dst, $this->im, 0, 0, $crop ? (int) (($sw - $cw) / 2) : 0, $crop ? (int) (($sh - $ch) / 2) : 0, imagesx($dst), imagesy($dst), $crop ? $cw : $sw, $crop ? $ch : $sh);
		$this->im = $dst; return true;
	}
	function save($path, $mime) { $ok = $mime === 'image/png' ? imagepng($this->im, $path) : ($mime === 'image/webp' ? imagewebp($this->im, $path) : imagejpeg($this->im, $path)); return $ok ? array('path' => $path) : new WP_Error('save', 'failed'); }
}
function wp_get_image_editor($f) { return new Test_Editor($f); }

require __DIR__ . '/../dbs-seo-connector/dbs-seo-connector.php';

$fail = 0;
function check($ok, $label) { global $fail; echo ($ok ? "ok   " : "FAIL ") . $label . "\n"; if (!$ok) $fail++; }

$base = sys_get_temp_dir() . '/dbs-media-' . getmypid() . '/uploads';
$dir = "$base/2025/06";
mkdir($dir, 0777, true);
$main = "$dir/Skyrocket-scaled.jpg";
$meta = array('width' => 2560, 'height' => 1707, 'original_image' => 'Skyrocket.jpg', 'sizes' => array(
	'large' => array('file' => 'Skyrocket-1024x683.jpg', 'width' => 1024, 'height' => 683),
	'medium' => array('file' => 'Skyrocket-300x200.jpg', 'width' => 300, 'height' => 200),
	'thumb' => array('file' => 'Skyrocket-150x150.jpg', 'width' => 150, 'height' => 150),
	'dup' => array('file' => 'Skyrocket-300x200.jpg', 'width' => 300, 'height' => 200),
));

$t = dbs_seo_media_targets($main, $meta);
check(count($t) === 5, 'targets: main, original and each size once');
check($t[1]['path'] === "$dir/Skyrocket.jpg" && $t[1]['w'] === 0, 'original image keeps its uploaded size');

check(dbs_seo_inside_uploads("$dir/a.jpg", $base), 'path inside uploads is allowed');
check(!dbs_seo_inside_uploads("$base/../wp-config.php", $base), 'path with .. is refused');
check(!dbs_seo_inside_uploads('/etc/passwd', $base), 'path outside uploads is refused');

// One size still exists: it must not be overwritten.
file_put_contents("$dir/Skyrocket-150x150.jpg", 'KEEP');
$src = sys_get_temp_dir() . '/dbs-src-' . getmypid() . '.png';
$im = imagecreatetruecolor(1600, 1200); imagefill($im, 0, 0, imagecolorallocate($im, 30, 120, 200)); imagepng($im, $src);

list($restored, $errors) = dbs_seo_restore_files($src, $main, $meta, $base);
check(!in_array('Skyrocket-150x150.jpg', $restored, true) && file_get_contents("$dir/Skyrocket-150x150.jpg") === 'KEEP', 'an existing file is never overwritten');
$s = getimagesize("$dir/Skyrocket-1024x683.jpg");
check($s && $s[0] === 1024 && $s[1] === 683 && $s['mime'] === 'image/jpeg', 'large size restored at 1024x683 as JPEG');
$s = getimagesize("$dir/Skyrocket-300x200.jpg");
check($s && $s[0] === 300 && $s[1] === 200, 'medium size restored at 300x200');
check(file_exists($main) && file_exists("$dir/Skyrocket.jpg"), 'main (scaled) and original files restored even when the upload is smaller');
check(count($errors) === 0, 'no errors');

// A size outside the uploads folder in tampered metadata is refused.
$bad = $meta; $bad['sizes'] = array('x' => array('file' => '../../../evil.jpg', 'width' => 10, 'height' => 10));
list($r2) = dbs_seo_restore_files($src, "$dir/Other.jpg", $bad, $base);
check(!file_exists(dirname($base) . '/evil.jpg') && !file_exists("$base/evil.jpg"), 'tampered size path cannot escape: basename only, stays in the folder');

// Where each missing image is used.
check(dbs_seo_media_stem('WhatsApp-Image-2024-09-27-at-4.41.59-PM-scaled.jpeg') === 'WhatsApp-Image-2024-09-27-at-4.41.59-PM', 'stem drops extension and -scaled');
check(dbs_seo_media_in_text('<img src="/wp-content/uploads/2024/09/gradient-300x200.png">', 9, 'gradient'), 'a resized copy in content counts');
check(dbs_seo_media_in_text('"url":"https:\/\/x.com\/wp-content\/uploads\/gradient.png"', 9, 'gradient'), 'escaped Elementor URL counts');
check(!dbs_seo_media_in_text('<img src="/uploads/gradient-2.png"> <img src="/uploads/old-gradient.png">', 9, 'gradient'), 'a different image with a similar name does not count');
check(dbs_seo_media_in_text('<img class="wp-image-12">', 12, 'zzz') && !dbs_seo_media_in_text('<img class="wp-image-123">', 12, 'zzz'), 'wp-image-ID matches that ID only');

function get_post_status($id) { return $id === 50 ? 'draft' : 'publish'; }
class Fake_DB {
	public $posts = 'wp_posts', $postmeta = 'wp_postmeta';
	function esc_like($s) { return addcslashes($s, '_%\\'); }
	function prepare($sql, $args) { return $sql; }
	function get_results($sql) {
		$o = function ($pid, $v) { return (object) array('post_id' => $pid, 'meta_value' => $v, 'pid' => $pid, 'body' => $v); };
		if (strpos($sql, "'_thumbnail_id'") !== false) return array($o(10, '7'));
		if (strpos($sql, "'_product_image_gallery'") !== false) return array($o(11, '3,8,7'));
		if (strpos($sql, "'_elementor_data'") !== false) return array($o(12, '[{"url":"https:\/\/x.com\/up\/squere-03-1024x910.png"}]'));
		return array($o(13, '<p><img src="/up/gradient.png" class="wp-image-8"></p>'), $o(10, '<img src="/up/squere-03.png">'));
	}
}
$wpdb = new Fake_DB();
$used = dbs_seo_media_usage(array(
	array('id' => 7, 'file' => 'squere-03.png', 'post' => null),
	array('id' => 8, 'file' => 'gradient.png', 'post' => array('id' => 50)),
	array('id' => 9, 'file' => 'unused.png', 'post' => array('id' => 13)),
));
check($used[7] === array(10, 11, 12), 'featured image, gallery and Elementor uses, each page once');
check($used[8] === array(11, 13), 'draft parent left out; gallery and content found');
check($used[9] === array(13), 'published parent is listed even when the content does not name the file');
check(dbs_seo_media_usage(array()) === array(), 'no images: no queries');

exit($fail ? 1 : 0);
