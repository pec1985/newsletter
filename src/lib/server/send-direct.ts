import { directEmailId, draftVersion } from './direct-email-drafts';
import { emailMaxWidth } from '../email-layout';
import { fail, redirect } from '@sveltejs/kit';

import { sql } from './db';
import { directEmailContent, hasDirectEmailText } from './direct-email-content';
import { appendSignature } from '../email-signature';
import { token } from './security';
import { sendEmail } from './send-email';
import { settings } from './settings';
import type { RequestEvent } from '@sveltejs/kit';
import { gmail, GoogleError } from './gmail';
import { checkThread, normalizedSubject } from './gmail-sync';
import { senderEmail as originalSender, replySubject } from './direct-follow-ups';

function requireUser(locals: App.Locals) {
	if (!locals.user) redirect(303, '/login?next=/direct-emails/compose');
}

export function readDraft(form: FormData) {
	const field = (name: string) => String(form.get(name) || '').trim();
	return {
		recipient: field('recipient'),
		senderEmail: field('senderEmail'),
		cc: field('cc'),
		subject: field('subject'),
		body: field('body')
	};
}

export async function sendDirect({ locals, request, params }: RequestEvent) {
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
	const client = await gmail();
	const rootId = params.id;
	if (rootId && !directEmailId.test(rootId)) return invalid('Invalid conversation.');
	const version = draftVersion(form);
	if (rootId && !version) return invalid('Reload the draft before sending.');
	const [root] = rootId
		? await sql`select * from direct_emails where id=${rootId} and status='sent' and replied_at is null and deleted_at is null and follow_up_of is null`
		: [];
	if (rootId && !root) return invalid('Conversation changed. Reload before sending.');
	if (client && senderEmail.toLowerCase() !== client.email)
		return invalid('Use the connected Gmail address or disconnect Gmail in Settings.');
	if (client) {
		// Credential failures happen before any delivery attempt. Leave the draft editable.
		try {
			await client.authenticate();
		} catch (e) {
			const message =
				e instanceof GoogleError
					? e.message
					: 'Could not authorize Gmail. Check Settings → Gmail and try again.';
			await sql`update gmail_connection set problem=${message} where email=${client.email}`;
			return invalid(message);
		}
	}
	if (root) {
		if (
			root.recipient !== recipient ||
			(originalSender(root.sender) && originalSender(root.sender) !== senderEmail)
		)
			return invalid('Keep the original sender and recipient for a follow-up.');
		if (root.gmail_thread && client) {
			if (root.gmail_account !== client.email)
				return invalid('Reconnect the original Gmail account to send in this thread.');
			if (
				normalizedSubject(root.subject) !== normalizedSubject(subject) &&
				subject !== replySubject(root.subject)
			)
				return invalid('Keep the original subject for Gmail threading.');
			if (!(await checkThread(client, root.id).catch(() => false)))
				return invalid(
					'Cannot confirm the latest Gmail thread. Reload the conversation and check Gmail before sending.'
				);
		}
	}
	if (!client && (!config.awsAccessKey || !config.awsSecretKey))
		return invalid('Configure Email delivery in Settings before sending.');
	const origin = URL.parse(process.env.APP_ORIGIN || '');
	if (origin?.protocol !== 'https:')
		return invalid('Set APP_ORIGIN to the public HTTPS address before sending tracked emails.');
	if (retryConfirmed && !rootId) {
		// Replayed confirmations must claim the same next attempt, even across tabs.
		const [prior] =
			await sql`update direct_emails set retry_id=coalesce(retry_id, gen_random_uuid())
				where id=${id} and status='unconfirmed' and follow_up_of is null and deleted_at is null returning retry_id`;
		if (!prior) return invalid('This attempt cannot be retried. Check email history.');
		id = prior.retry_id;
	}
	const unconfirmed = () =>
		fail(502, {
			message: 'Delivery was not confirmed. Check your sent mail before retrying.',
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
	const claimed =
		root && version
			? await sql.begin(async (tx) => {
					const [active] =
						await tx`select id from direct_emails where id=${root.id} and replied_at is null and deleted_at is null for update`;
					if (!active) return;
					const [row] =
						await tx`update direct_emails set status='sending',token=${trackingToken},links=${links},sender=${sender},cc=${copies},
				subject=${subject},body_html=${previewHtml},draft_body=${body},revision=revision+1
				where id=${id} and follow_up_of=${root.id} and revision=${version.revision} and deleted_at is null
				and status=${retryConfirmed ? 'unconfirmed' : 'draft'} returning id`;
					return row;
				})
			: (
					await sql`insert into direct_emails (id,token,recipient,cc,subject,links,body_html,sender,draft_body)
			values (${id},${trackingToken},${recipient},${copies},${subject},${links},${previewHtml},${sender},${body}) on conflict (id) do update set
			status='sending',token=excluded.token,recipient=excluded.recipient,cc=excluded.cc,
			subject=excluded.subject,links=excluded.links,body_html=excluded.body_html,sender=excluded.sender,draft_body=excluded.draft_body
			where direct_emails.status='draft' and direct_emails.follow_up_of is null and direct_emails.deleted_at is null returning id`
				)[0];
	if (!claimed) {
		const [existing] = await sql`select status from direct_emails where id=${id}`;
		if (existing?.status === 'sent') redirect(303, '/direct-emails#history');
		if (!root && existing?.status === 'unconfirmed') return unconfirmed();
		return fail(409, {
			message: 'This draft changed or is no longer available. Reload before sending.',
			submissionId: id,
			unconfirmed: false,
			...draft
		});
	}
	let providerId: string | null,
		thread: string | null = null,
		messageId: string | null = null;
	try {
		if (client) {
			const refs = root?.gmail_thread
				? (
						await sql`select message_id from direct_emails where (id=${root.id} or follow_up_of=${root.id}) and status='sent' and message_id is not null order by sent_at`
					).map((r) => r.message_id)
				: [];
			const result = await client.send(
				config.senderName,
				recipient,
				copies,
				content,
				root?.gmail_thread ?? undefined,
				refs
			);
			providerId = result.id;
			thread = result.thread;
			messageId = result.messageId;
		} else providerId = await sendEmail({ ...config, senderEmail }, recipient, content, copies);
	} catch (e) {
		const rejection =
			e instanceof GoogleError && [400, 401, 403, 404, 429].includes(e.status) ? e : null;
		if (client && rejection && [401, 403].includes(rejection.status))
			await sql`update gmail_connection set problem=${rejection.message} where email=${client.email}`;
		const restore = retryConfirmed ? null : rejection;
		await sql`update direct_emails set status=${restore ? 'draft' : 'unconfirmed'},sender=${restore ? senderEmail : sender} where id=${id}`;
		// Reload the saved content and the new revision after a claimed follow-up fails.
		if (root)
			redirect(
				303,
				'/direct-emails/' + root.id + '?delivery=' + (restore ? 'rejected' : 'unknown') + '#draft'
			);
		return restore ? invalid(restore.message) : unconfirmed();
	}
	await sql`update direct_emails set status='sent',sent_at=now(),provider_id=${providerId},provider=${client ? 'gmail' : 'ses'},
			gmail_account=${client?.email ?? null},gmail_thread=${thread},message_id=${messageId} where id=${id}`;
	redirect(303, rootId ? '/direct-emails/' + rootId : '/direct-emails#history');
}
