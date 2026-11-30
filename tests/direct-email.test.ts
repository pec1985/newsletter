import { expect, test } from 'bun:test';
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
