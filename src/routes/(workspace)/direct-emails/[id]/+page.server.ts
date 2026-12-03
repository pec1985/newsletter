import { error, redirect } from '@sveltejs/kit';
import { sql } from '#lib/server/db.js';
import type { Actions, PageServerLoad } from './$types';

function requireMessage(locals: App.Locals, id: string) {
	if (!locals.user) redirect(303, '/login?next=' + encodeURIComponent('/direct-emails/' + id));
	if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) error(404, 'Email not found.');
}

export const load: PageServerLoad = async ({ locals, params }) => {
	requireMessage(locals, params.id);
	const [message] = await sql<
		{
			status: string;
			sender: string | null;
			created_at: Date;
			recipient: string;
			cc: string[];
			subject: string;
			body_html: string | null;
		}[]
	>`select status,sender,created_at,recipient,cc,subject,body_html from direct_emails where id=${params.id} and deleted_at is null`;
	if (!message) error(404, 'Email not found.');
	if (message.status === 'draft') redirect(303, `/direct-emails/compose?draft=${params.id}`);
	return { message };
};

export const actions = {
	delete: async ({ locals, params }) => {
		requireMessage(locals, params.id);
		await sql`update direct_emails set deleted_at=now() where id=${params.id} and deleted_at is null`;
		redirect(303, '/direct-emails#history');
	}
} satisfies Actions;
