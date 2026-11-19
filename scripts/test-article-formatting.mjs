import test from 'node:test';import assert from 'node:assert/strict';
import {articleToHtml} from '../lib/article-html.ts';
import {MarkdownManager,Markdown} from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import {TableKit} from '@tiptap/extension-table';
const sample='## Useful heading\n\nA **bold** statement and *italic* text with [Products](https://example.com/products).\n\n1. First step\n2. Second step\n\n> A useful quote.\n\n| Option | Value |\n| --- | --- |\n| PLA | Water |';
test('visual editor Markdown round-trip retains headings, emphasis, lists, links and tables',()=>{
 const manager=new MarkdownManager({extensions:[StarterKit,TableKit,Markdown]});const parsed=manager.parse(sample);const result=manager.serialize(parsed);const html=articleToHtml(result);
 for(const expected of ['<h2>Useful heading</h2>','<strong>bold</strong>','<em>italic</em>','<ol>','<blockquote>','<table>','https://example.com/products'])assert.ok(html.includes(expected),expected);
});
test('website formatting escapes raw scripts and strips credential links, javascript and event handlers',()=>{
 const html=articleToHtml('<img src=x onerror=alert(1)>\n\n<script>alert(1)</script>\n\n[bad](javascript:alert) [credentials](https://user:pass@example.com)\n\n**Safe text**');
 assert.doesNotMatch(html,/<script|<img|href="javascript:|href="https:\/\/user:/);assert.match(html,/&lt;script&gt;/);assert.match(html,/<strong>Safe text<\/strong>/);
});
