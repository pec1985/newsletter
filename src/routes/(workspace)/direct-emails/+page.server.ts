import { error, fail, redirect } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { sql } from '#lib/server/db.js';
import { directEmailContent } from '#lib/server/direct-email-content.js';
import { token } from '#lib/server/security.js';
import { sendEmail } from '#lib/server/send-email.js';
import { settings } from '#lib/server/settings.js';
import type { Actions, PageServerLoad } from './$types';

const historyPageSize = 25;

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) redirect(303, '/login?next=/direct-emails');
	const before = url.searchParams.get('before');
	if (before !== null && !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(before))
		error(400, 'Invalid email history cursor.');
	// Resolve the cursor in Postgres to retain the full timestamp precision.
	const boundary = before
		? sql`where (created_at, id) < (select created_at, id from direct_emails where id = ${before})`
		: sql``;
	const rows = await sql<
		{
			id: string;
			recipient: string;
			subject: string;
			status: string;
			created_at: Date;
			first_opened_at: Date | null;
			click_count: number;
		}[]
	>`select id,recipient,subject,status,created_at,first_opened_at,click_count from direct_emails
		${boundary} order by created_at desc, id desc limit ${historyPageSize + 1}`;
	const messages = rows.slice(0, historyPageSize);
	return {
		submissionId: randomUUID(),
		messages,
		before,
		nextCursor: rows.length > historyPageSize ? messages[historyPageSize - 1].id : null
	};
};

export const actions = {
	default: async ({ locals, request }) => {
		if (!locals.user) redirect(303, '/login?next=/direct-emails');
		const form = await request.formData();
		const field = (key: string) => String(form.get(key) || '').trim();
		const recipient = field('recipient'),
			subject = field('subject'),
			body = field('body');
		const invalid = (message: string) => fail(400, { message, recipient, subject, body });
		const id = field('submissionId');
		if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id))
			return invalid('Reload the form before sending.');
		if (recipient.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipient))
			return invalid('Enter one recipient email address.');
		if (!subject || subject.length > 250 || /[\r\n]/.test(subject))
			return invalid('Enter a subject of up to 250 characters.');
		if (!body || body.length > 50000) return invalid('Enter a message of up to 50,000 characters.');
		const config = await settings(true);
		if (!config.awsAccessKey || !config.awsSecretKey || !config.senderEmail)
			return invalid('Configure Email delivery and a sender address in Settings before sending.');
		const origin = URL.parse(process.env.APP_ORIGIN || '');
		if (origin?.protocol !== 'https:')
			return invalid('Set APP_ORIGIN to the public HTTPS address before sending tracked emails.');
		const trackingToken = token();
		const { links, content } = directEmailContent(subject, body, origin, trackingToken);
		const [claimed] = await sql`insert into direct_emails (id,token,recipient,subject,links)
			values (${id},${trackingToken},${recipient},${subject},${links}) on conflict (id) do nothing returning id`;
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
