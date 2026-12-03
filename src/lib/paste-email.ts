import sanitizeHtml from 'sanitize-html';
import TurndownService from 'turndown';

const converter = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-' });

export function emailClipboardMarkdown(html: string) {
	const clean = sanitizeHtml(html, {
		allowedTags: [
			'div',
			'p',
			'br',
			'a',
			'h1',
			'h2',
			'h3',
			'h4',
			'h5',
			'h6',
			'ul',
			'ol',
			'li',
			'strong',
			'b',
			'em',
			'i'
		],
		allowedAttributes: { a: ['href'], ol: ['start'] },
		allowedSchemes: ['https', 'http'],
		allowProtocolRelative: false,
		transformTags: { h4: 'h3', h5: 'h3', h6: 'h3' }
	});
	return converter.turndown(clean);
}
