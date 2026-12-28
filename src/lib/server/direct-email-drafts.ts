import { z } from 'zod';
import { sql } from './db';
import { token } from './security';

export const directDraftFields = {
	recipient: z.string().trim().max(254).default(''),
	senderEmail: z.string().trim().max(254).default(''),
	cc: z.string().trim().max(13000).default('').describe('Comma-separated CC addresses'),
	subject: z.string().trim().max(250).default(''),
	body: z.string().max(50000).default('').describe('Markdown message before signature')
};

export const directDraftSchema = z.object(directDraftFields);
export const directEmailId = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

export type DraftVersion = { id: string; revision: number };

export function draftVersion(form: FormData): DraftVersion | null {
	const id = form.get('submissionId');
	const revision = form.get('revision');
	if (
		typeof id !== 'string' ||
		!directEmailId.test(id) ||
		typeof revision !== 'string' ||
		!/^\d+$/.test(revision) ||
		Number(revision) > 2147483647
	)
		return null;
	return { id, revision: Number(revision) };
}

type DirectDraft = z.output<typeof directDraftSchema>;

export function senderEmail(sender: string | null) {
	return sender?.match(/<([^<>]+)>$/)?.[1] ?? sender ?? '';
}

function ccAddresses(cc: string) {
	return cc ? cc.split(',').map((address) => address.trim()) : [];
}

export async function saveDirectDraft(id: string, draft: DirectDraft) {
	const { recipient, senderEmail, cc, subject, body } = draft;
	const copies = ccAddresses(cc);
	const [saved] = await sql`insert into direct_emails
		(id,token,status,recipient,sender,cc,subject,draft_body,links)
		values (${id},${token()},'draft',${recipient},${senderEmail},${copies},${subject},${body},'{}')
		on conflict (id) do update set recipient=excluded.recipient,sender=excluded.sender,
			cc=excluded.cc,subject=excluded.subject,draft_body=excluded.draft_body,revision=direct_emails.revision+1
		where direct_emails.follow_up_of is null and direct_emails.status='draft' and direct_emails.deleted_at is null returning id`;
	return Boolean(saved);
}

export async function updateDirectDraft(
	id: string,
	draft: Partial<DirectDraft>,
	revision?: number,
	conversationId?: string
) {
	const [target] = await sql<
		{
			follow_up_of: string | null;
			recipient: string | null;
			sender: string | null;
			draft_sender: string | null;
		}[]
	>`select draft.follow_up_of, original.recipient, original.sender, draft.sender as draft_sender
		from direct_emails draft
		left join direct_emails original on original.id=draft.follow_up_of
			and original.deleted_at is null and original.replied_at is null
		where draft.id=${id} and draft.status='draft' and draft.deleted_at is null
			and (draft.follow_up_of is null or original.id is not null)`;
	if (!target || (conversationId && target.follow_up_of !== conversationId.toLowerCase())) return;
	if (target.follow_up_of) {
		// Only the web editor can choose a sender when the original has none.
		const expectedSender =
			senderEmail(target.sender) || (conversationId ? undefined : senderEmail(target.draft_sender));
		if (
			(draft.recipient !== undefined && draft.recipient !== target.recipient) ||
			(draft.senderEmail !== undefined &&
				expectedSender !== undefined &&
				draft.senderEmail !== expectedSender)
		)
			return {
				error:
					'Keep the original sender and recipient for a follow-up. If the original has no sender, keep the draft’s sender.'
			};
	}

	const from = target.follow_up_of && !conversationId ? null : (draft.senderEmail ?? null);
	const body = draft.body ?? null;
	const copies = draft.cc === undefined ? null : ccAddresses(draft.cc);
	const [updated] = await sql<{ revision: number }[]>`update direct_emails set
		recipient=coalesce(${draft.recipient ?? null},recipient),
		sender=coalesce(${from},sender),
		cc=coalesce(${copies}::text[],cc),
		subject=coalesce(${draft.subject ?? null},subject),
		draft_body=coalesce(${body},draft_body),
		body_html=case
			when follow_up_of is null or draft_body is distinct from coalesce(${body},draft_body)
			then null else body_html end,
		revision=revision+1
		where id=${id} and status='draft' and deleted_at is null
		and follow_up_of is not distinct from ${target.follow_up_of}::uuid
		and revision=coalesce(${revision ?? null},revision)
		returning revision`;
	return updated;
}

export async function deleteDirectDraft(id: string) {
	const [deleted] = await sql`update direct_emails set deleted_at=now()
			where id=${id} and follow_up_of is null and status='draft' and deleted_at is null
			returning id`;
	return Boolean(deleted);
}
