import { expect, test } from 'bun:test';
import { newsletterContent, senderAddress } from '../src/lib/server/send-email';

const message = {
	email: 'editor@example.com',
	name: 'Editor',
	subject: 'Hello {{name}}',
	body: 'Hi **{{name}}**. [Read more](https://example.com/news)'
};

test('test email renders both formats and preserves authored links without tracking', () => {
	const content = newsletterContent(message);
	expect(content.Subject.Data).toBe('Hello Editor');
	expect(content.Body.Html.Data).toContain('<strong>Editor</strong>');
	expect(content.Body.Html.Data).toContain('href="https://example.com/news"');
	expect(content.Body.Text.Data).toContain('Hi **Editor**');
	expect(JSON.stringify(content)).not.toMatch(/track\/|unsubscribe/i);
	expect(content.Headers).toBeUndefined();
});

test('campaign delivery retains its open pixel and one-click unsubscribe', () => {
	const content = newsletterContent(message, {
		origin: new URL('https://newsletter.example'),
		token: 'abc'
	});
	expect(content.Body.Html.Data).toContain('https://newsletter.example/track/abc');
	expect(content.Body.Text.Data).toContain('https://newsletter.example/unsubscribe/abc');
	expect(content.Headers).toContainEqual({
		Name: 'List-Unsubscribe',
		Value: '<https://newsletter.example/unsubscribe/abc/one-click>'
	});
});

test('newsletter From address uses the configured sender name when present', () => {
	const email = 'info@volandoo.com';
	expect(senderAddress(email, 'Pedro Enrique')).toBe('"Pedro Enrique" <info@volandoo.com>');
	expect(senderAddress(email, 'Pedro "P", Enrique')).toBe(
		'"Pedro \\"P\\", Enrique" <info@volandoo.com>'
	);
	expect(senderAddress(email, 'José')).toBe('=?UTF-8?B?Sm9zw6k=?= <info@volandoo.com>');
	expect(senderAddress(email, 'Pedro\r\nEnrique')).toBe('"Pedro Enrique" <info@volandoo.com>');
	expect(senderAddress(email)).toBe(email);
	expect(senderAddress(email, '  ')).toBe(email);
});

test('custom font size styles the HTML body and default leaves it unset', () => {
	const original = newsletterContent(message).Body;
	expect(original.Html.Data).not.toContain('font-size');
	expect(newsletterContent(message, undefined, '').Body).toEqual(original);
	const custom = newsletterContent(message, undefined, '16').Body;
	expect(custom.Html.Data).toContain('<div style="font-size: 16px"><p>');
	expect(custom.Text).toEqual(original.Text);
});

test('selected widths center the complete HTML email and fit smaller screens', () => {
	const delivery = { origin: new URL('https://newsletter.example'), token: 'abc' };
	const withImage = { ...message, body: message.body + '\n![Photo](https://example.com/pic.png)' };
	const original = newsletterContent(withImage, delivery, '18');
	for (const width of ['480', '600', '720']) {
		const content = newsletterContent(withImage, delivery, '18', width);
		const html = content.Body.Html.Data;
		expect(html).toContain('<table role="presentation" align="center" width="100%"');
		expect(html).toContain(`width: 100%; max-width: ${width}px`);
		expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
		expect(html).toContain(`width="${Math.min(Number(width), 560)}"`);
		expect(html).toContain('<td><div style="font-size: 18px">');
		expect(html).toContain('/unsubscribe/abc');
		expect(html).toContain('</div></td></tr></table>');
		expect(content.Body.Text).toEqual(original.Body.Text);
	}
	expect(original.Body.Html.Data).not.toContain('<table');
	expect(original.Body.Html.Data).toContain('width:100%;max-width:560px;height:auto');
	for (const unset of ['', 'invalid']) {
		expect(newsletterContent(withImage, delivery, '18', unset)).toEqual(original);
	}
});
