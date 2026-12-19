import { sql } from './db';

export async function deleteNewsletterDraft(id: string) {
	return sql.begin(async (tx) => {
		const [draft] = await tx`select status from campaigns where id=${id} for update`;
		if (!draft) return { status: 404, message: 'Campaign not found.' };
		if (draft.status !== 'draft')
			return { status: 409, message: 'Only unsent drafts can be deleted.' };
		const [delivery] = await tx`select id from deliveries where campaign_id=${id} limit 1`;
		if (delivery)
			return { status: 409, message: 'A campaign with delivery records cannot be deleted.' };
		// Prepared versions cascade; uploaded images remain available to other campaigns.
		await tx`delete from campaigns where id=${id}`;
		return null;
	});
}
