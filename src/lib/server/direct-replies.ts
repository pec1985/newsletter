import { sql } from './db';

export async function stopFollowUps(
	id: string,
	reason: 'manual' | 'gmail' | 'external' | 'dismissed',
	date = new Date()
) {
	return sql.begin(async (tx) => {
		const [root] =
			await tx`select replied_at,reply_source,external_sent_at from direct_emails where id=${id}
			and follow_up_of is null and deleted_at is null and status='sent' for update`;
		if (!root || (reason === 'external' && root.external_sent_at && root.external_sent_at >= date))
			return;
		await tx`update direct_emails set revision=revision+1 where id=${id}`;
		if (reason === 'dismissed') {
			await tx`update direct_emails set dismissed_at=now(),generation_error=null where id=${id}`;
			await tx`update direct_emails set status='discarded',deleted_at=now() where follow_up_of=${id} and status='draft'`;
			return;
		} else if (reason === 'external')
			await tx`update direct_emails set external_sent_at=${date} where id=${id}`;
		else if (!root.replied_at || (reason === 'gmail' && root.reply_source === 'manual'))
			await tx`update direct_emails set replied_at=${date},reply_source=${reason},candidate_at=null where id=${id}`;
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
