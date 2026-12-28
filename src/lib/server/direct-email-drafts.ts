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
	revision?: number
) {
	const copies = draft.cc === undefined ? null : ccAddresses(draft.cc);
	const [updated] = await sql<{ revision: number }[]>`update direct_emails set
		recipient=coalesce(${draft.recipient ?? null},recipient),
		sender=coalesce(${draft.senderEmail ?? null},sender),
		cc=coalesce(${copies}::text[],cc),
		subject=coalesce(${draft.subject ?? null},subject),
		draft_body=coalesce(${draft.body ?? null},draft_body),
		body_html=null,revision=revision+1
		where id=${id} and status='draft' and deleted_at is null and follow_up_of is null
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
