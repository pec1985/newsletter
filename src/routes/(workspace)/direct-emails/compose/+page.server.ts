import { emailMaxWidth } from '#lib/email-layout.js';
import { fail, redirect } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { sql } from '#lib/server/db.js';
import { directEmailContent, hasDirectEmailText } from '#lib/server/direct-email-content.js';
import { appendSignature } from '#lib/email-signature.js';
import { token } from '#lib/server/security.js';
import { sendEmail } from '#lib/server/send-email.js';
import { settings } from '#lib/server/settings.js';
import type { Actions, PageServerLoad } from './$types';

function requireUser(locals: App.Locals) {
	if (!locals.user) redirect(303, '/login?next=/direct-emails/compose');
}

export const load: PageServerLoad = ({ locals }) => {
	requireUser(locals);
	return { submissionId: randomUUID() };
};

function readDraft(form: FormData) {
	const field = (name: string) => String(form.get(name) || '').trim();
	return {
		recipient: field('recipient'),
		subject: field('subject'),
		body: field('body')
	};
}

export const actions = {
	send: async ({ locals, request }) => {
		requireUser(locals);
		const form = await request.formData();
		const field = (key: string) => String(form.get(key) || '').trim();
		const { recipient, subject, body } = readDraft(form);
		const invalid = (message: string) => fail(400, { message, recipient, subject, body });
		const id = field('submissionId');
		if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id))
			return invalid('Reload the form before sending.');
		if (recipient.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipient))
			return invalid('Enter one recipient email address.');
		if (!subject || subject.length > 250 || /[\r\n]/.test(subject))
			return invalid('Enter a subject of up to 250 characters.');
		if (!hasDirectEmailText(body) || body.length > 50000)
			return invalid('Enter a message of up to 50,000 characters.');
		const config = await settings(true);
		if (!config.awsAccessKey || !config.awsSecretKey || !config.senderEmail)
			return invalid('Configure Email delivery and a sender address in Settings before sending.');
		const origin = URL.parse(process.env.APP_ORIGIN || '');
		if (origin?.protocol !== 'https:')
			return invalid('Set APP_ORIGIN to the public HTTPS address before sending tracked emails.');
		const trackingToken = token();
		const { links, content, previewHtml } = directEmailContent(
			subject,
			appendSignature(body, config.signature),
			origin,
			trackingToken,
			'markdown',
			emailMaxWidth(config.emailMaxWidth)
		);
		const sender = config.senderName?.trim()
			? `${config.senderName.trim()} <${config.senderEmail}>`
			: config.senderEmail;
		const [claimed] = await sql`insert into direct_emails (id,token,recipient,subject,links,body_html,sender)
			values (${id},${trackingToken},${recipient},${subject},${links},${previewHtml},${sender}) on conflict (id) do nothing returning id`;
		if (claimed) {
			try {
				await sendEmail(config, recipient, content);
			} catch {
				await sql`update direct_emails set status='unconfirmed' where id=${id}`;
				return fail(502, {
					message: 'SES did not confirm the send. Check delivery before trying again.',
					recipient,
					subject,
					body
				});
			}
			await sql`update direct_emails set status='sent' where id=${id}`;
		}
		redirect(303, '/direct-emails#history');
	}
} satisfies Actions;
