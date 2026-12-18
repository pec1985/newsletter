import { error } from '@sveltejs/kit';
import { sql } from '../../../../../lib/server/db';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	if (!/^[a-f0-9]{64}$/.test(params.token) || !/^[1-9]\d{0,5}$/.test(params.link)) error(404);
	const index = Number(params.link);
	const [row] = await sql`update direct_emails set click_count=click_count+1
		where token=${params.token} and links[${index}] is not null returning links[${index}] as destination`;
	if (!row) error(404);
	return new Response(null, {
		status: 302,
		headers: {
			Location: row.destination,
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'no-referrer'
		}
	});
};
