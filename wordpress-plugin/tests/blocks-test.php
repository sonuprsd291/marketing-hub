<?php
// Text-block editing (plugin 1.3): the design stays, only words inside headings / paragraphs / list items change.
$GLOBALS['caps']['edit_post'] = true;
function blocks($value, $url = 'https://example.com/about/') { return apply('content_blocks', is_string($value) ? $value : json_encode($value), array(), $url); }
function structure() { return dbs_seo_structure_of('https://example.com/about/'); }

/* Gutenberg page with columns, an image, a button and a testimonial */
$gb = <<<HTML
<!-- wp:heading {"level":1} -->
<h1 class="wp-block-heading">Plastic-free water</h1>
<!-- /wp:heading -->

<!-- wp:columns {"style":{"spacing":{"blockGap":"40px"}}} -->
<div class="wp-block-columns"><!-- wp:column -->
<div class="wp-block-column"><!-- wp:paragraph {"fontSize":"large"} -->
<p class="has-large-font-size">We make <a href="/shop/">refillable</a> bottles for 120 hotels.</p>
<!-- /wp:paragraph --></div>
<!-- /wp:column -->

<!-- wp:column -->
<div class="wp-block-column"><!-- wp:image {"id":5} -->
<figure class="wp-block-image"><img src="https://example.com/a.jpg" alt="bottle"/></figure>
<!-- /wp:image --></div>
<!-- /wp:column --></div>
<!-- /wp:columns -->

<!-- wp:buttons -->
<div class="wp-block-buttons"><!-- wp:button -->
<div class="wp-block-button"><a class="wp-block-button__link">Get a quote</a></div>
<!-- /wp:button --></div>
<!-- /wp:buttons -->

<!-- wp:quote -->
<blockquote class="wp-block-quote"><!-- wp:paragraph -->
<p>Best supplier we have had.</p>
<!-- /wp:paragraph --></blockquote>
<!-- /wp:quote -->

<!-- wp:list -->
<ul class="wp-block-list"><!-- wp:list-item -->
<li>Free delivery</li>
<!-- /wp:list-item -->

<!-- wp:list-item -->
<li>Custom logo</li>
<!-- /wp:list-item --></ul>
<!-- /wp:list -->

<!-- wp:list -->
<ul><li>Old style item</li><li>Second old item</li></ul>
<!-- /wp:list -->

<!-- wp:paragraph -->
<p>[contact-form-7 id="1"]</p>
<!-- /wp:paragraph -->
HTML;
$GLOBALS['posts'][10] = array('ID' => 10, 'post_type' => 'page', 'post_title' => 'About', 'post_content' => $gb);
$GLOBALS['opts']['show_on_front'] = 'page'; $GLOBALS['opts']['page_on_front'] = 10;
$s = structure();
$ids = array_column($s['blocks'], 'id');
$texts = array_column($s['blocks'], 'text', 'id');
ok($s['builder'] === 'gutenberg' && $s['object'] === 'page' && $s['front'] === true && $s['editable'] && $s['hash'] === md5($gb), 'structure: gutenberg front page');
ok($ids === array('b:0', 'b:2.0.0', 'b:8.0', 'b:8.1', 'b:10#0', 'b:10#1'), 'structure: text blocks in order (' . implode(',', $ids) . ')');
ok($texts['b:2.0.0'] === 'We make refillable bottles for 120 hotels.' && $s['blocks'][0]['level'] === 1 && $s['blocks'][1]['html'] === 'We make <a href="/shop/">refillable</a> bottles for 120 hotels.', 'structure: text, level and inner html');
ok(!in_array('Best supplier we have had.', $texts, true) && !in_array('Get a quote', $texts, true) && $s['kept'] >= 3, 'structure: testimonial, button, image and form are kept out');

$r = blocks(array('hash' => $s['hash'], 'edits' => array(
	array('id' => 'b:2.0.0', 'html' => 'We make <a href="/shop/">refillable</a> glass bottles for 120 hotels across India.<script>x</script>'),
	array('id' => 'b:8.1', 'html' => 'Your logo, printed'),
	array('id' => 'b:10#1', 'html' => 'Second item, rewritten'),
), 'insert' => array('after' => 'b:8.1', 'items' => array(array('kind' => 'heading', 'html' => 'Questions'), array('kind' => 'paragraph', 'html' => 'Answers here.')))));
$c = $GLOBALS['posts'][10]['post_content'];
ok(!is_wp_error($r) && $r['before'] === $gb && $r['changed'] === 3, 'blocks: edits applied, exact old content returned');
ok(strpos($c, '<p class="has-large-font-size">We make <a href="/shop/">refillable</a> glass bottles for 120 hotels across India.x</p>') !== false && strpos($c, '<script') === false, 'blocks: paragraph text changed inside its own tag and class, scripts stripped');
ok(strpos($c, '<!-- wp:columns {"style":{"spacing":{"blockGap":"40px"}}} -->') !== false && strpos($c, '<img src="https://example.com/a.jpg" alt="bottle"/>') !== false && strpos($c, 'Get a quote') !== false && strpos($c, 'Best supplier we have had.') !== false, 'blocks: columns, image, button and testimonial untouched');
ok(strpos($c, "<li>Your logo, printed</li>") !== false && strpos($c, '<li>Old style item</li><li>Second item, rewritten</li>') !== false, 'blocks: list items (new and old style) changed');
ok(preg_match('#<!-- /wp:list -->\s*<!-- wp:heading -->\s*<h2 class="wp-block-heading">Questions</h2>\s*<!-- /wp:heading -->\s*<!-- wp:paragraph -->\s*<p>Answers here.</p>#', $c) === 1, 'blocks: new section inserted after the list as real blocks');
$p2 = parse_blocks($c);
ok(serialize_blocks($p2) === $c, 'blocks: result is valid block markup');
$restore = $r['object']['restore'];
ok($restore['kind'] === 'post_content' && $restore['hash'] === md5($c), 'blocks: restore info returned');

// rollback refuses when the page was edited since; works otherwise
$GLOBALS['posts'][10]['post_content'] = $c . "\n<!-- wp:paragraph --><p>Added later by the client</p><!-- /wp:paragraph -->";
$rb = blocks(array('restore' => $gb, 'kind' => 'post_content', 'hash' => $restore['hash']));
ok(is_wp_error($rb) && $rb->code === 'dbs_seo_changed', 'rollback: refused when the page changed afterwards');
$GLOBALS['posts'][10]['post_content'] = $c;
$rb = blocks(array('restore' => $gb, 'kind' => 'post_content', 'hash' => $restore['hash']));
ok(!is_wp_error($rb) && $GLOBALS['posts'][10]['post_content'] === $gb, 'rollback: exact original content restored');

// stale draft / bad input
ok(blocks(array('hash' => 'nope', 'edits' => array(array('id' => 'b:0', 'html' => 'x heading'))))->code === 'dbs_seo_changed', 'blocks: stale hash refused');
ok(is_wp_error(blocks(array('hash' => md5($gb), 'edits' => array(array('id' => 'b:4', 'html' => 'button text'))))), 'blocks: a button block cannot be edited');
ok(is_wp_error(blocks(array('hash' => md5($gb), 'edits' => array(array('id' => 'b:0', 'html' => '<b> </b>'))))), 'blocks: emptying a block refused');
ok(is_wp_error(blocks('{bad')), 'blocks: bad JSON refused');
ok($GLOBALS['posts'][10]['post_content'] === $gb, 'blocks: refused changes leave the page alone');

/* Classic editor post (no <p> tags stored) */
$classic = "Intro paragraph about bottles.\n\n<h2>Why glass</h2>\n\nGlass is <strong>clean</strong>.\n\n<blockquote>Quoted customer words.</blockquote>\n\n<img src=\"x.jpg\">";
$GLOBALS['posts'][10] = array('ID' => 10, 'post_type' => 'post', 'post_title' => 'Blog', 'post_content' => $classic);
$GLOBALS['opts']['page_on_front'] = 99;
$s = structure();
ok($s['builder'] === 'classic' && $s['object'] === 'post' && !$s['front'] && array_column($s['blocks'], 'text') === array('Intro paragraph about bottles.', 'Why glass', 'Glass is clean.'), 'classic: paragraphs and heading found, quote skipped');
$r = blocks(array('hash' => $s['hash'], 'edits' => array(array('id' => 'c:2', 'html' => 'Glass is <strong>clean</strong> and endlessly recyclable.')), 'insert' => array('after' => 'c:2', 'items' => array(array('kind' => 'heading', 'html' => 'FAQ')))));
$c = $GLOBALS['posts'][10]['post_content'];
ok(!is_wp_error($r) && strpos($c, '<p>Glass is <strong>clean</strong> and endlessly recyclable.</p>') !== false && strpos($c, 'Quoted customer words.') !== false && strpos($c, '<img src="x.jpg">') !== false, 'classic: text changed, quote and image kept');
ok(strpos($c, "recyclable.</p>\n\n<h2>FAQ</h2>") !== false, 'classic: new section after the chosen paragraph');
blocks(array('restore' => $classic, 'kind' => 'post_content', 'hash' => $r['object']['restore']['hash']));
ok($GLOBALS['posts'][10]['post_content'] === $classic, 'classic: rollback exact');

/* Elementor page */
$layout = array(array('id' => 's1', 'elType' => 'container', 'settings' => array('padding' => '40'), 'elements' => array(
	array('id' => 'h1', 'elType' => 'widget', 'widgetType' => 'heading', 'settings' => array('title' => 'Refill, <b>reuse</b>', 'header_size' => 'h1', 'title_color' => '#123')),
	array('id' => 't1', 'elType' => 'widget', 'widgetType' => 'text-editor', 'settings' => array('editor' => '<p>We serve 120 hotels.</p><p>Call +91 98765 43210.</p>')),
	array('id' => 'b1', 'elType' => 'widget', 'widgetType' => 'button', 'settings' => array('text' => 'Get a quote')),
	array('id' => 'i1', 'elType' => 'widget', 'widgetType' => 'image', 'settings' => array()),
)));
$GLOBALS['posts'][10] = array('ID' => 10, 'post_type' => 'page', 'post_title' => 'Home', 'post_content' => '<p>fallback</p>');
update_post_meta(10, '_elementor_edit_mode', 'builder');
update_post_meta(10, '_elementor_data', wp_slash(json_encode($layout)));
$raw = get_post_meta(10, '_elementor_data');
$s = structure();
ok($s['builder'] === 'elementor' && array_column($s['blocks'], 'id') === array('e:h1', 'e:t1') && $s['blocks'][0]['level'] === 1 && $s['kept'] === 2 && $s['canInsert'] === false, 'elementor: heading + text widgets listed, button and image kept');
ok(is_wp_error(blocks(array('hash' => $s['hash'], 'insert' => array('items' => array(array('kind' => 'paragraph', 'html' => 'More text here')))))), 'elementor: new sections refused');
$r = blocks(array('hash' => $s['hash'], 'edits' => array(array('id' => 'e:t1', 'html' => '<p>We serve 120 hotels across Kerala and Goa.</p><p>Call +91 98765 43210.</p>'), array('id' => 'e:h1', 'html' => 'Refill, <b>reuse</b>, repeat<p>x</p>'))));
$d = json_decode(get_post_meta(10, '_elementor_data'), true)[0];
ok(!is_wp_error($r) && $r['before'] === $raw && $d['elements'][1]['settings']['editor'] === '<p>We serve 120 hotels across Kerala and Goa.</p><p>Call +91 98765 43210.</p>', 'elementor: text widget changed');
ok($d['elements'][0]['settings'] === array('title' => 'Refill, <b>reuse</b>, repeatx', 'header_size' => 'h1', 'title_color' => '#123') && $d['settings'] === array('padding' => '40') && $d['elements'][2]['settings']['text'] === 'Get a quote', 'elementor: heading text changed (inline only), styles and button untouched');
ok($GLOBALS['posts'][10]['post_content'] === '<p>fallback</p>', 'elementor: post content untouched');
blocks(array('restore' => $raw, 'kind' => 'elementor', 'hash' => $r['object']['restore']['hash']));
ok(get_post_meta(10, '_elementor_data') === $raw, 'elementor: rollback exact');
ok(is_wp_error(blocks(array('hash' => md5($raw), 'edits' => array(array('id' => 'e:b1', 'html' => 'Buy now')))))
	&& get_post_meta(10, '_elementor_data') === $raw, 'elementor: button text cannot be changed');
delete_post_meta(10, '_elementor_edit_mode'); delete_post_meta(10, '_elementor_data');

/* Other builders */
update_post_meta(10, '_et_pb_use_builder', 'on');
$s = structure();
ok($s['editable'] === false && strpos($s['reason'], 'Divi') !== false, 'divi: structure says edit it in Divi');
delete_post_meta(10, '_et_pb_use_builder');
