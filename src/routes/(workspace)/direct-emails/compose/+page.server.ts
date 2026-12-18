import {
	directDraftSchema,
	directEmailId,
	saveDirectDraft
} from '#lib/server/direct-email-drafts.js';
import { readDraft, sendDirect } from '#lib/server/send-direct.js';
import { gmailStatus } from '#lib/server/gmail.js';
import { randomUUID } from 'node:crypto';
import { error, fail, redirect } from '@sveltejs/kit';

import { sql } from '#lib/server/db.js';
import type { Actions, PageServerLoad } from './$types';

function requireUser(locals: App.Locals) {
	if (!locals.user) redirect(303, '/login?next=/direct-emails/compose');
}

export const load: PageServerLoad = async ({ locals, url }) => {
	requireUser(locals);
	const account = (await gmailStatus())?.email;
	const id = url.searchParams.get('draft');
	if (id === null) return { account, submissionId: randomUUID(), draft: null };
	if (!directEmailId.test(id)) error(404, 'Draft not found.');
	const [draft] = await sql<
		{ recipient: string; senderEmail: string; cc: string; subject: string; body: string }[]
	>`select recipient,sender as "senderEmail",array_to_string(cc,', ') as cc,subject,draft_body as body from direct_emails where id=${id} and follow_up_of is null and status='draft' and deleted_at is null`;
	if (!draft) error(404, 'Draft not found.');
	return { account, submissionId: id, draft };
};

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
	send: sendDirect
} satisfies Actions;
