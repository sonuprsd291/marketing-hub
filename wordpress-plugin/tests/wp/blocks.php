<?php
// Block parse/serialize functions copied from WordPress core (GPLv2+), so the stub test
// handles block markup exactly like WordPress does.
require_once __DIR__ . '/class-wp-block-parser.php';

function serialize_block_attributes($block_attributes) {
	$encoded_attributes = wp_json_encode($block_attributes, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
	$encoded_attributes = preg_replace('/--/', '\\u002d\\u002d', $encoded_attributes);
	$encoded_attributes = preg_replace('/</', '\\u003c', $encoded_attributes);
	$encoded_attributes = preg_replace('/>/', '\\u003e', $encoded_attributes);
	$encoded_attributes = preg_replace('/&/', '\\u0026', $encoded_attributes);
	$encoded_attributes = preg_replace('/\\\\"/', '\\u0022', $encoded_attributes);
	return $encoded_attributes;
}
function strip_core_block_namespace($block_name = null) {
	if (is_string($block_name) && str_starts_with($block_name, 'core/')) return substr($block_name, 5);
	return $block_name;
}
function get_comment_delimited_block_content($block_name, $block_attributes, $block_content) {
	if (is_null($block_name)) return $block_content;
	$serialized_block_name = strip_core_block_namespace($block_name);
	$serialized_attributes = empty($block_attributes) ? '' : serialize_block_attributes($block_attributes) . ' ';
	if (empty($block_content)) return sprintf('<!-- wp:%s %s/-->', $serialized_block_name, $serialized_attributes);
	return sprintf('<!-- wp:%s %s-->%s<!-- /wp:%s -->', $serialized_block_name, $serialized_attributes, $block_content, $serialized_block_name);
}
function serialize_block($block) {
	$block_content = '';
	$index = 0;
	foreach ($block['innerContent'] as $chunk) $block_content .= is_string($chunk) ? $chunk : serialize_block($block['innerBlocks'][$index++]);
	if (!is_array($block['attrs'])) $block['attrs'] = array();
	return get_comment_delimited_block_content($block['blockName'], $block['attrs'], $block_content);
}
function serialize_blocks($blocks) { return implode('', array_map('serialize_block', $blocks)); }
function parse_blocks($content) { $p = new WP_Block_Parser(); return $p->parse($content); }
