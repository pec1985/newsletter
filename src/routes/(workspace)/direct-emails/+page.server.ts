import { error, redirect } from '@sveltejs/kit';
import { sql } from '#lib/server/db.js';
import type { PageServerLoad } from './$types';

const historyPageSize = 20;

export const load: PageServerLoad = async ({ locals, url, depends }) => {
	if (!locals.user) redirect(303, '/login?next=/direct-emails');
	depends('app:direct-email-history');
	const before = url.searchParams.get('before');
	if (before !== null && !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(before))
		error(400, 'Invalid email history cursor.');
	// Resolve the cursor in Postgres to retain the full timestamp precision.
	const boundary = before
		? sql`and (created_at, id) < (select created_at, id from direct_emails where id = ${before})`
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
	>`select id,recipient,subject,status,created_at,first_opened_at,click_count from direct_emails where deleted_at is null
		${boundary} order by created_at desc, id desc limit ${historyPageSize + 1}`;
	const messages = rows.slice(0, historyPageSize);
	return {
		messages,
		before,
		nextCursor: rows.length > historyPageSize ? messages[historyPageSize - 1].id : null
	};
};
