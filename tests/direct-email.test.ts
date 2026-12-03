import { expect, test } from 'bun:test';
import { emailClipboardMarkdown } from '../src/lib/paste-email';
import { appendSignature } from '../src/lib/email-signature';
import { directEmailContent } from '../src/lib/server/direct-email-content';

test('tracks web links in both message formats and keeps direct mail free of list headers', () => {
	const origin = new URL('https://newsletter.example');
	const base = origin.origin + '/track/direct/token';
	const { links, content } = directEmailContent(
		'An introduction',
		'Hi <Alex>!\nSee https://example.org/a?q=1&v=2, then https://example.org/b.',
		origin,
		'token'
	);
	expect(links).toEqual(['https://example.org/a?q=1&v=2', 'https://example.org/b']);
	expect(content.Body.Html.Data).toContain('Hi &lt;Alex&gt;!<br>');
	expect(content.Body.Html.Data).toContain('href="' + base + '/1"');
	expect(content.Body.Html.Data).toContain('src="' + base + '"');
	expect(content.Body.Text.Data).toBe('Hi <Alex>!\nSee ' + base + '/1, then ' + base + '/2.');
	expect(JSON.stringify(content)).not.toMatch(/unsubscribe|list-id/i);
});

test('adds open tracking to a message with no web links', () => {
	const { links, content } = directEmailContent(
		'Hello',
		'Write to me@example.org',
		new URL('https://newsletter.example'),
		'token'
	);
	expect(links).toEqual([]);
	expect(content.Body.Text.Data).toBe('Write to me@example.org');
	expect(content.Body.Html.Data).toContain('/track/direct/token');
});

test('preserves safe editor formatting and tracks labeled and pasted links', () => {
	const { links, content } = directEmailContent(
		'Intro',
		'<p><strong>Hola</strong> <a href="https://example.org/kit">Media kit</a></p><ul><li><em>First</em></li></ul><a href="https://example.org/">https://example.org/</a><img src="https://example.org/pixel"><script>alert(1)</script>',
		new URL('https://newsletter.example'),
		'token',
		'html'
	);
	expect(links).toEqual(['https://example.org/kit', 'https://example.org/']);
	expect(content.Body.Html.Data).toContain('<strong>Hola</strong>');
	expect(content.Body.Html.Data).toContain('<ul><li><em>First</em></li></ul>');
	expect(content.Body.Html.Data).not.toMatch(/example.org\/pixel|<script>/);
	expect(content.Body.Text.Data).toContain(
		'Media kit (https://newsletter.example/track/direct/token/1)'
	);
	expect(content.Body.Text.Data).not.toContain('example.org');
});

test('preserves a colon-containing link label in the plain-text email', () => {
	const { content } = directEmailContent(
		'Pricing',
		'<a href="https://example.org/pricing">Pricing:2026</a>',
		new URL('https://newsletter.example'),
		'token',
		'html'
	);
	expect(content.Body.Text.Data).toBe(
		'Pricing:2026 (https://newsletter.example/track/direct/token/1)'
	);
});

test('saves the signed message for viewing before adding recipient tracking', () => {
	const body = 'Hello!';
	expect(appendSignature(body, '')).toBe(body);
	const { previewHtml, content, links } = directEmailContent(
		'Intro',
		appendSignature(body, 'Thanks,\\nAlex · [Website](https://example.org/)'),
		new URL('https://newsletter.example'),
		'token',
		'markdown'
	);
	expect(previewHtml).toContain('href="https://example.org/"');
	expect(previewHtml).not.toContain('/track/direct/');
	expect(links).toEqual(['https://example.org/']);
	expect(content.Body.Html.Data).toContain('Thanks,<br>');
	expect(content.Body.Text.Data).toContain('Alex · Website');
});

test('rich clipboard HTML carries headings, lists and labeled links into the delivered email', () => {
	const markdown = emailClipboardMarkdown(
		'<h2>Updates</h2><ul><li>Read <a href="https://example.org/news">our news</a></li></ul>'
	);
	const { links, previewHtml, content } = directEmailContent(
		'News',
		markdown,
		new URL('https://newsletter.example'),
		'token',
		'markdown'
	);
	expect(links).toEqual(['https://example.org/news']);
	expect(previewHtml).toContain('<h2>Updates</h2>');
	expect(previewHtml).toContain('<li>Read <a href="https://example.org/news">our news</a></li>');
	expect(content.Body.Text.Data).toMatch(/Updates\s+• Read our news/);
});
