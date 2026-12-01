import { error, redirect } from '@sveltejs/kit';
import { sql } from '#lib/server/db.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	if (!locals.user) redirect(303, '/login?next=/direct-emails');
	if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(params.id))
		error(404, 'Email not found.');
	const [message] = await sql<
		{
			sender: string | null;
			created_at: Date;
			recipient: string;
			subject: string;
			body_html: string | null;
		}[]
	>`select sender,created_at,recipient,subject,body_html from direct_emails where id=${params.id}`;
	if (!message) error(404, 'Email not found.');
	return { message };
};
