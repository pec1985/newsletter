import { LinkifyIt } from 'linkify-it';
import { escapeHtml } from '../email';

const linkify = new LinkifyIt({ fuzzyEmail: false, fuzzyLink: false });

export function directEmailContent(subject: string, body: string, origin: URL, token: string) {
	const base = origin.origin + '/track/direct/' + token;
	const links: string[] = [];
	let html = '';
	let text = '';
	let offset = 0;
	for (const match of linkify.match(body) || []) {
		if (!['http:', 'https:'].includes(match.schema) || !URL.canParse(match.url)) continue;
		const trackingUrl = base + '/' + links.push(new URL(match.url).href);
		const before = body.slice(offset, match.index);
		html += escapeHtml(before) + '<a href="' + trackingUrl + '">' + escapeHtml(match.raw) + '</a>';
		text += before + trackingUrl;
		offset = match.lastIndex;
	}
	html += escapeHtml(body.slice(offset));
	text += body.slice(offset);
	html = html.replace(/\r?\n/g, '<br>') + '<img src="' + base + '" width="1" height="1" alt="">';
	return {
		links,
		content: {
			Subject: { Data: subject, Charset: 'UTF-8' },
			Body: { Html: { Data: html, Charset: 'UTF-8' }, Text: { Data: text, Charset: 'UTF-8' } }
		}
	};
}
