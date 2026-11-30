import { LinkifyIt } from 'linkify-it';
import { parseDocument, DomUtils } from 'htmlparser2';
import sanitizeHtml from 'sanitize-html';
import { escapeHtml, renderEmail } from '../email';

const linkify = new LinkifyIt({ fuzzyEmail: false, fuzzyLink: false });
export function cleanDirectEmail(html: string) {
	return sanitizeHtml(html, {
		allowedTags: [
			'p',
			'br',
			'strong',
			'b',
			'em',
			'i',
			'ul',
			'ol',
			'li',
			'a',
			'h1',
			'h2',
			'h3',
			'hr',
			'img'
		],
		allowedAttributes: { a: ['href'], img: ['src', 'alt', 'width', 'style'] },
		allowedSchemes: ['http', 'https'],
		allowProtocolRelative: false,
		nestingLimit: 40,
		transformTags: {
			a: (tagName, attrs) => {
				const url = URL.parse(attrs.href || '');
				const attribs: Record<string, string> = {};
				if (url && ['http:', 'https:'].includes(url.protocol)) attribs.href = url.href;
				return { tagName, attribs };
			}
		}
	});
}

export function hasDirectEmailText(html: string) {
	return Boolean(DomUtils.textContent(parseDocument(html)).trim());
}

export function directEmailContent(
	subject: string,
	body: string,
	origin: URL,
	token: string,
	format: 'text' | 'html' | 'markdown' = 'text',
	maxWidth?: number
) {
	const base = origin.origin + '/track/direct/' + token;
	const links: string[] = [];
	function track(url: string) {
		return base + '/' + links.push(new URL(url).href);
	}
	const source =
		format === 'markdown'
			? cleanDirectEmail(renderEmail(body, undefined, maxWidth))
			: format === 'html'
				? cleanDirectEmail(body)
				: escapeHtml(body).replace(/\r?\n/g, '<br>');
	const document = parseDocument(source);
	type Node = (typeof document.children)[number];
	let html = '';
	let text = '';
	function render(node: Node, insideLink = false) {
		if (node.type === 'text') {
			let offset = 0;
			for (const match of insideLink ? [] : linkify.match(node.data) || []) {
				if (!['http:', 'https:'].includes(match.schema) || !URL.canParse(match.url)) continue;
				const before = node.data.slice(offset, match.index);
				const tracked = track(match.url);
				html += escapeHtml(before) + '<a href="' + tracked + '">' + escapeHtml(match.raw) + '</a>';
				text += before + tracked;
				offset = match.lastIndex;
			}
			html += escapeHtml(node.data.slice(offset));
			text += node.data.slice(offset);
			return;
		}
		if (node.type !== 'tag') return;
		if (node.name === 'img') {
			const image = URL.parse(node.attribs.src || '');
			if (image && ['http:', 'https:'].includes(image.protocol)) {
				html +=
					format === 'markdown'
						? DomUtils.getOuterHTML(node)
						: `<img src="${escapeHtml(image.href)}" alt="${escapeHtml(node.attribs.alt || '')}">`;
				if (node.attribs.alt) text += '[Image: ' + node.attribs.alt + ']';
			}
			return;
		}
		if (node.name === 'hr') {
			html += '<hr>';
			text += '\n';
			return;
		}
		if (node.name === 'br') {
			html += '<br>';
			text += '\n';
			return;
		}
		const href = node.name === 'a' && node.attribs.href ? track(node.attribs.href) : null;
		html += href ? '<a href="' + href + '">' : '<' + node.name + '>';
		if (node.name === 'li') text += '• ';
		const labelStart = text.length;
		for (const child of node.children) render(child, insideLink || Boolean(href));
		html += '</' + node.name + '>';
		if (href) {
			const label = text.slice(labelStart);
			const labelUrl = URL.parse(label);
			const isHttpUrl = labelUrl && ['http:', 'https:'].includes(labelUrl.protocol);
			text = text.slice(0, labelStart) + (label && !isHttpUrl ? label + ' (' + href + ')' : href);
		}
		if (['p', 'li'].includes(node.name)) text += '\n';
	}
	document.children.forEach((node) => render(node));
	html += '<img src="' + base + '" width="1" height="1" alt="">';
	return {
		links,
		content: {
			Subject: { Data: subject, Charset: 'UTF-8' },
			Body: {
				Html: { Data: html, Charset: 'UTF-8' },
				Text: { Data: text.trimEnd(), Charset: 'UTF-8' }
			}
		}
	};
}
