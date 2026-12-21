=== DBS SEO Connector ===
Contributors: marketingwithdbs
Requires at least: 5.9
Tested up to: 6.8
Requires PHP: 7.4
Stable tag: 1.7.0
License: GPLv2 or later

Applies on-page SEO fixes approved in DBS Marketing Hub: SEO titles, meta descriptions, H1s, image alt text, canonical URLs, indexing, JSON-LD schema, social share tags, 301 redirects and refreshed page content. Works with Elementor headings; other page builders are refused safely.

== Description ==
Nothing changes on the site until a fix is approved in Marketing Hub. Each change returns the previous value so it can be rolled back with one click.
Works with Yoast SEO, Rank Math or SEOPress. Without an SEO plugin it outputs the tags itself.
Authenticates with a WordPress Application Password over HTTPS.

== Changelog ==

= 1.7.0 =
* Publishes /llms.txt and the IndexNow key file approved in Marketing Hub (administrator login only). The approved file replaces one made by an SEO plugin; removing it in the Hub restores the previous behaviour.

= 1.6.2 =
* Draft addresses (?p=ID or ?page_id=ID) now reach that post instead of the home page. Any other address with a query string is refused.

= 1.6.1 =
* Redirects now apply only when the old address no longer exists (WordPress would show a 404). A page that is live again is never redirected away.

= 1.6.0 =
* Missing images now list the published pages that show each one (featured image, product gallery, content or Elementor), so you can tell which image it is.

= 1.4.0 =
* Updates itself automatically from DBS Marketing Hub through WordPress's normal background updates. No more manual uploads after this version.

= 1.3.0 =
* Content refreshes edit only the text inside headings, paragraphs and list items (block editor, classic editor and Elementor). Images, buttons, columns and styles are never touched.
* New endpoint /dbs-seo/v1/structure lists the page type, builder and editable text blocks.
* Replacing a whole page that has images, buttons or layout blocks is refused.
* Undo restores the exact earlier content, and is refused if the page was edited since.
