import test from 'node:test';
import assert from 'node:assert/strict';
import { iconCandidates, imageTypeOf, siteUrl } from '../lib/site-icon-rules.ts';

const page = 'https://example.com/in/';

test('a website typed without https still works; junk does not', () => {
  assert.equal(siteUrl(' example.com '), 'https://example.com/');
  assert.equal(siteUrl('http://example.com/in'), 'http://example.com/in');
  for (const bad of [null, '', 'not a site', 'localhost']) assert.equal(siteUrl(bad), null);
});

test('the smallest sharp icon is tried first and /favicon.ico last', () => {
  const html = `<link rel="shortcut icon" href="/s.png" sizes="32x32"><LINK href='//cdn.example.com/a.png?x=1&amp;w=180' rel='apple-touch-icon'>
    <link rel=icon sizes=512x512 href=big.png><link rel="icon" href="/m.png" sizes="96x96"><link rel="stylesheet" href="/x.css">`;
  assert.deepEqual(iconCandidates(html, page), ['https://example.com/m.png', 'https://cdn.example.com/a.png?x=1&w=180', 'https://example.com/in/big.png', 'https://example.com/s.png', 'https://example.com/favicon.ico']);
});

test('no icon, commented-out, mask and data: icons fall back to /favicon.ico', () => {
  for (const html of ['', '<!-- <link rel="icon" href="/old.png"> -->', '<link rel="mask-icon" href="/m.svg">', '<link rel="icon" href="data:image/png;base64,AA">', '<link rel="icon" href="/favicon.ico">'])
    assert.deepEqual(iconCandidates(html, page), ['https://example.com/favicon.ico']);
});

test('the type comes from the file, so an HTML error page is never an icon', () => {
  const text = (s) => new TextEncoder().encode(s);
  assert.equal(imageTypeOf(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13])), 'image/png');
  assert.equal(imageTypeOf(new Uint8Array([0, 0, 1, 0, 1])), 'image/x-icon');
  assert.equal(imageTypeOf(text('<?xml version="1.0"?>\n<!-- x --><svg xmlns="a">')), 'image/svg+xml');
  assert.equal(imageTypeOf(text('<!doctype html><html><svg>')), null);
  assert.equal(imageTypeOf(new Uint8Array()), null);
});
