import { error, redirect } from '@sveltejs/kit';
import { sql } from '#lib/server/db.js';
import { directEmailId } from '#lib/server/direct-email-drafts.js';
import { conversations, type Conversation } from '#lib/server/direct-conversations.js';
import type { PageServerLoad } from './$types';

const filters = ['All', 'Drafts ready', 'Awaiting reply', 'Follow-up due', 'Replied'];
export const load: PageServerLoad = async ({ locals, url, depends }) => {
	if (!locals.user) redirect(303, '/login?next=/direct-emails');
	depends('app:direct-email-history');
	const before = url.searchParams.get('before');
	if (before !== null && !directEmailId.test(before)) error(400, 'Invalid email history cursor.');
	const filter = url.searchParams.get('filter') || 'All';
	if (!filters.includes(filter)) error(400, 'Invalid filter.');
	const boundary = before
		? sql`and (created_at,id)<(select created_at,id from direct_emails where id=${before})`
		: sql``;
	const states = (name: string) =>
		name === 'Drafts ready' ? ['Draft', 'Follow-up draft ready'] : [name];
	const rows = await sql<Conversation[]>`select * from (${conversations}) c where true
		${filter === 'All' ? sql`` : sql`and state in ${sql(states(filter))}`} ${boundary}
		order by created_at desc,id desc limit 21`;
	const counts =
		await sql`select state,count(*)::int as total from (${conversations}) c group by state`;
	return {
		messages: rows.slice(0, 20),
		before,
		nextCursor: rows.length > 20 ? rows[19].id : null,
		filter,
		filters: filters.map((name) => ({
			name,
			count: counts.reduce(
				(sum, c) => sum + (name === 'All' || states(name).includes(c.state) ? c.total : 0),
				0
			)
		}))
	};
};
