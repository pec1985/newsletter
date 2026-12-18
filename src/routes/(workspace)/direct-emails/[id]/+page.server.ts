import { error, fail, redirect } from '@sveltejs/kit';
import { sql } from '#lib/server/db.js';
import {
	deleteDirectDraft,
	directEmailId,
	directDraftSchema,
	draftVersion
} from '#lib/server/direct-email-drafts.js';
import { conversations, type Conversation } from '#lib/server/direct-conversations.js';
import { stopFollowUps, undoReply, dismissFollowUps } from '#lib/server/direct-replies.js';
import { createFollowUp, senderEmail } from '#lib/server/direct-follow-ups.js';
import { sendDirect, readDraft } from '#lib/server/send-direct.js';
import type { Actions, PageServerLoad } from './$types';

function requireMessage(locals: App.Locals, id: string) {
	if (!locals.user) redirect(303, '/login?next=' + encodeURIComponent('/direct-emails/' + id));
	if (!directEmailId.test(id)) error(404);
	return id;
}

export const load: PageServerLoad = async ({ locals, params }) => {
	const id = requireMessage(locals, params.id);
	const [root] = await sql<Conversation[]>`select * from (${conversations}) c where id=${id}`;
	if (!root) {
		const [child] =
			await sql`select follow_up_of from direct_emails where id=${id} and deleted_at is null`;
		if (child?.follow_up_of) redirect(303, '/direct-emails/' + child.follow_up_of);
		error(404, 'Conversation not found.');
	}
	if (root.status === 'draft') redirect(303, '/direct-emails/compose?draft=' + id);
	const rows = await sql<
		{
			id: string;
			status: string;
			sender: string | null;
			cc: string[];
			recipient: string;
			subject: string;
			created_at: Date;
			sent_at: Date | null;
			body_html: string | null;
			draft_body: string | null;
			open_count: number;
			click_count: number;
			revision: number;
			provider: string | null;
		}[]
	>`
		select id,status,sender,cc,recipient,subject,created_at,sent_at,body_html,draft_body,open_count,click_count,revision,provider from direct_emails
		where (id=${id} or follow_up_of=${id}) and deleted_at is null order by (id=${id}) desc,coalesce(sent_at,created_at),id`;
	const draft = rows.find(
		(m) => m.id !== id && (m.status === 'draft' || (m.status === 'unconfirmed' && !root.replied_at))
	);
	return {
		root,
		messages: rows.filter((m) => m !== draft),
		draft: draft
			? {
					...draft,
					senderEmail: senderEmail(draft.sender),
					body: draft.draft_body || '',
					cc: draft.cc.join(', ')
				}
			: null
	};
};

export const actions = {
	send: sendDirect,
	save: async ({ locals, params, request }) => {
		const id = requireMessage(locals, params.id);
		const form = await request.formData();
		const data = directDraftSchema.safeParse(readDraft(form));
		const draft = draftVersion(form);
		if (!data.success || !draft)
			return fail(400, { message: 'Check the draft fields and length.' });
		const { subject, body, cc, recipient, senderEmail: from } = data.data;
		const [original] =
			await sql`select recipient,sender from direct_emails where id=${id} and replied_at is null and deleted_at is null`;
		if (
			!original ||
			original.recipient !== recipient ||
			(original.sender && senderEmail(original.sender) !== from)
		)
			return fail(400, { message: 'Keep the original sender and recipient for a follow-up.' });
		const copies = cc ? cc.split(',').map((s) => s.trim()) : [];
		const saved =
			await sql`update direct_emails set draft_body=${body},subject=${subject},cc=${copies},sender=${from},revision=revision+1 where id=${draft.id}
			and follow_up_of=${id} and status='draft' and deleted_at is null and revision=${draft.revision}`;
		if (!saved.count)
			return fail(409, { message: 'Draft changed or cancelled. Reload the conversation.' });
		redirect(303, '/direct-emails/' + id + '#draft');
	},
	update: async ({ locals, params, request }) => {
		const id = requireMessage(locals, params.id);
		const form = await request.formData();
		const intent = form.get('intent');
		if (intent === 'reply' || intent === 'confirm') {
			const [row] = await sql`select candidate_at from direct_emails where id=${id}`;
			await stopFollowUps(
				id,
				'manual',
				intent === 'confirm' ? (row?.candidate_at ?? new Date()) : new Date()
			);
		} else if (intent === 'undo') await undoReply(id);
		else if (intent === 'dismiss' || intent === 'discard') {
			const expected = draftVersion(form);
			if ((intent === 'discard' && !expected) || !(await dismissFollowUps(id, expected)))
				return fail(409, { message: 'Conversation changed. Reload before discarding.' });
		} else if (intent === 'ignore')
			await sql`update direct_emails set candidate_at=null where id=${id}`;
		else if (intent === 'manual' || intent === 'regenerate' || intent === 'blank') {
			try {
				const expected = draftVersion(form);
				const created =
					intent === 'regenerate'
						? expected && (await createFollowUp(id, { mode: intent, expected }))
						: await createFollowUp(id, { mode: intent });
				if (!created)
					return fail(409, {
						message: 'Conversation changed. Reload to review its current status.'
					});
			} catch {
				return fail(502, {
					message: 'Could not create a suggestion. Check AI settings or write a draft manually.'
				});
			}
			redirect(303, '/direct-emails/' + id + '#draft');
		} else error(400);
		redirect(303, '/direct-emails/' + id);
	},
	deleteDraft: async ({ locals, params }) => {
		const id = requireMessage(locals, params.id);
		if (!(await deleteDirectDraft(id)))
			error(409, 'This draft is no longer available. Check email history.');
		redirect(303, '/direct-emails#history');
	},
	delete: async ({ locals, params }) => {
		const id = requireMessage(locals, params.id);
		await sql.begin(async (tx) => {
			await tx`update direct_emails set deleted_at=now() where id=${id} and follow_up_of is null and deleted_at is null`;
			await tx`update direct_emails set deleted_at=now() where follow_up_of=${id} and deleted_at is null`;
		});
		redirect(303, '/direct-emails#history');
	}
} satisfies Actions;
