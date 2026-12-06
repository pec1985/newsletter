import {
	directDraftSchema,
	directEmailId,
	saveDirectDraft
} from '#lib/server/direct-email-drafts.js';
import { emailMaxWidth } from '#lib/email-layout.js';
import { error, fail, redirect } from '@sveltejs/kit';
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

export const load: PageServerLoad = async ({ locals, url }) => {
	requireUser(locals);
	const id = url.searchParams.get('draft');
	if (id === null) return { submissionId: randomUUID(), draft: null };
	if (!directEmailId.test(id)) error(404, 'Draft not found.');
	const [draft] = await sql<
		{ recipient: string; senderEmail: string; cc: string; subject: string; body: string }[]
	>`select recipient,sender as "senderEmail",array_to_string(cc,', ') as cc,subject,draft_body as body from direct_emails where id=${id} and status='draft' and deleted_at is null`;
	if (!draft) error(404, 'Draft not found.');
	return { submissionId: id, draft };
};

function readDraft(form: FormData) {
	const field = (name: string) => String(form.get(name) || '').trim();
	return {
		recipient: field('recipient'),
		senderEmail: field('senderEmail'),
		cc: field('cc'),
		subject: field('subject'),
		body: field('body')
	};
}

export const actions = {
	save: async ({ locals, request }) => {
		requireUser(locals);
		const form = await request.formData();
		const submissionId = String(form.get('submissionId') || '');
		const draft = readDraft(form);
		const invalid = (status: 400 | 409, message: string) =>
			fail(status, { ...draft, submissionId, message, unconfirmed: false });
		if (!directEmailId.test(submissionId)) return invalid(400, 'Reload the form before saving.');
		const parsed = directDraftSchema.safeParse(draft);
		if (!parsed.success)
			return invalid(
				400,
				parsed.error.issues.map((issue) => issue.path.join('.') + ': ' + issue.message).join(' ')
			);
		if (!(await saveDirectDraft(submissionId, parsed.data)))
			return invalid(409, 'This email is no longer a draft. Check email history.');
		redirect(303, '/direct-emails#history');
	},
	send: async ({ locals, request }) => {
		requireUser(locals);
		const form = await request.formData();
		const field = (key: string) => String(form.get(key) || '').trim();
		const draft = readDraft(form);
		const { recipient, senderEmail, cc, subject, body } = draft;
		let id = field('submissionId');
		const retryConfirmed = field('deliveryChecked') === 'yes';
		const invalid = (message: string) =>
			fail(400, { message, submissionId: id, unconfirmed: retryConfirmed, ...draft });
		if (!directEmailId.test(id)) return invalid('Reload the form before sending.');
		const validAddress = (address: string) =>
			address.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(address);
		if (!validAddress(recipient)) return invalid('Enter one recipient email address.');
		if (!validAddress(senderEmail)) return invalid('Enter one From email address.');
		const copies = cc ? cc.split(',').map((address) => address.trim()) : [];
		if (copies.some((address) => !validAddress(address)))
			return invalid('Enter CC email addresses separated by commas.');
		if (copies.length > 49) return invalid('Enter up to 49 CC addresses.');
		if (!subject || subject.length > 250 || /[\r\n]/.test(subject))
			return invalid('Enter a subject of up to 250 characters.');
		if (!hasDirectEmailText(body) || body.length > 50000)
			return invalid('Enter a message of up to 50,000 characters.');
		const config = await settings(true);
		if (!config.awsAccessKey || !config.awsSecretKey)
			return invalid('Configure Email delivery in Settings before sending.');
		const origin = URL.parse(process.env.APP_ORIGIN || '');
		if (origin?.protocol !== 'https:')
			return invalid('Set APP_ORIGIN to the public HTTPS address before sending tracked emails.');
		if (retryConfirmed) {
			// Replayed confirmations must claim the same next attempt, even across tabs.
			const [prior] =
				await sql`update direct_emails set retry_id=coalesce(retry_id, gen_random_uuid())
				where id=${id} and status='unconfirmed' returning retry_id`;
			if (!prior) return invalid('This attempt cannot be retried. Check email history.');
			id = prior.retry_id;
		}
		const unconfirmed = () =>
			fail(502, {
				message: 'SES did not confirm delivery. Check delivery before retrying.',
				submissionId: id,
				unconfirmed: true,
				...draft
			});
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
			? `${config.senderName.trim()} <${senderEmail}>`
			: senderEmail;
		const [claimed] =
			await sql`insert into direct_emails (id,token,recipient,cc,subject,links,body_html,sender,draft_body)
			values (${id},${trackingToken},${recipient},${copies},${subject},${links},${previewHtml},${sender},${body}) on conflict (id) do update set
			status='sending',token=excluded.token,recipient=excluded.recipient,cc=excluded.cc,
			subject=excluded.subject,links=excluded.links,body_html=excluded.body_html,sender=excluded.sender,draft_body=excluded.draft_body
			where direct_emails.status='draft' and direct_emails.deleted_at is null returning id`;
		if (!claimed) {
			const [existing] = await sql`select status from direct_emails where id=${id}`;
			if (existing?.status === 'sent') redirect(303, '/direct-emails#history');
			if (existing?.status === 'unconfirmed') return unconfirmed();
			return fail(409, {
				message: 'This send is still in progress. Check email history for its status.',
				submissionId: id,
				unconfirmed: false,
				...draft
			});
		}
		try {
			await sendEmail({ ...config, senderEmail }, recipient, content, copies);
		} catch {
			await sql`update direct_emails set status='unconfirmed' where id=${id}`;
			return unconfirmed();
		}
		await sql`update direct_emails set status='sent' where id=${id}`;
		redirect(303, '/direct-emails#history');
	}
} satisfies Actions;
