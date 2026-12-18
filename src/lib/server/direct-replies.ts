import { sql } from './db';
import type { DraftVersion } from './direct-email-drafts';

// Serialize dismissal with generation and sending. A tab that never saw the
// current draft must not be able to delete it.
export async function dismissFollowUps(id: string, expected: DraftVersion | null) {
	return sql.begin(async (tx) => {
		const [root] = await tx`select id from direct_emails where id=${id} and follow_up_of is null
			and status='sent' and replied_at is null and deleted_at is null for update`;
		if (!root) return false;
		if (expected) {
			const discarded = await tx`update direct_emails set status='discarded',deleted_at=now()
				where follow_up_of=${id} and status='draft' and deleted_at is null
				and id=${expected.id} and revision=${expected.revision}`;
			if (!discarded.count) return false;
		} else if (
			(
				await tx`select id from direct_emails where follow_up_of=${id} and deleted_at is null and status in ('draft','sending','unconfirmed')`
			).length
		)
			return false;
		await tx`update direct_emails set dismissed_at=now(),generation_error=null,revision=revision+1 where id=${id}`;
		return true;
	});
}

export async function stopFollowUps(
	id: string,
	reason: 'manual' | 'gmail' | 'external',
	date = new Date()
) {
	return sql.begin(async (tx) => {
		const [root] =
			await tx`select replied_at,reply_source,external_sent_at from direct_emails where id=${id}
			and follow_up_of is null and deleted_at is null and status='sent' for update`;
		if (!root || (reason === 'external' && root.external_sent_at && root.external_sent_at >= date))
			return;
		await tx`update direct_emails set revision=revision+1 where id=${id}`;
		if (reason === 'external')
			await tx`update direct_emails set external_sent_at=${date} where id=${id}`;
		else if (!root.replied_at || (reason === 'gmail' && root.reply_source === 'manual'))
			await tx`update direct_emails set replied_at=${date},reply_source=${reason},candidate_at=null where id=${id}`;
		if (reason !== 'manual') {
			await tx`update direct_emails set status='cancelled',revision=revision+1 where follow_up_of=${id} and status='unconfirmed' and deleted_at is null`;
		}
		// Retain the saved text but invalidate every outstanding form for this draft.
		await tx`update direct_emails set status=${reason === 'manual' ? 'paused' : 'cancelled'},revision=revision+1 where follow_up_of=${id} and status in ('draft','paused') and deleted_at is null`;
	});
}

export async function undoReply(id: string) {
	await sql.begin(async (tx) => {
		const result =
			await tx`update direct_emails set replied_at=null,reply_source=null,revision=revision+1 where id=${id} and reply_source='manual' and deleted_at is null`;
		if (result.count)
			await tx`update direct_emails set status='draft',revision=revision+1 where follow_up_of=${id} and status='paused' and deleted_at is null`;
	});
}
