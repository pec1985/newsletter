import { sql } from './db';
import { error } from '@sveltejs/kit';

export async function unsubscribeContact(token: string) {
	if (!/^[a-f0-9]{64}$/.test(token)) error(404);
	const [row] =
		await sql`select c.id,c.email,c.locale,c.unsubscribed,d.campaign_id from deliveries d
		join contacts c on c.id=d.contact_id and lower(c.email)=lower(d.email) where d.token=${token}`;
	if (!row) error(404);
	return row;
}

export async function recordUnsubscribe(token: string, reason: string) {
	if (!/^[a-f0-9]{64}$/.test(token)) error(404);
	await sql.begin(async (tx) => {
		const [delivery] = await tx`select d.id, c.id as contact_id from deliveries d
			join contacts c on c.id=d.contact_id and lower(c.email)=lower(d.email)
			where d.token=${token} for update of c`;
		if (!delivery) error(404);
		await tx`with changed as (
			update contacts set unsubscribed=true, unsubscribed_at=now(), unsubscribe_reason=${reason}
			where id=${delivery.contact_id} and not unsubscribed returning unsubscribed_at
		) update deliveries set unsubscribed_at=coalesce(deliveries.unsubscribed_at, changed.unsubscribed_at)
			from changed where deliveries.id=${delivery.id}`;
	});
}
