import type { Handle } from '@sveltejs/kit/hooks';
import { sql } from '#lib/server/db.js';
import { digest } from '#lib/server/security.js';
export const handle: Handle = async ({ event, resolve }) => {
	const { request } = event;
	// The token exchange authenticates the client and code without browser cookies.
	if (
		request.method === 'POST' &&
		(event.route.id === '/unsubscribe/[token]/one-click' || event.route.id === '/oauth/token')
	)
		return resolve(event);
	// authorizeContacts validates bearer credentials and checks Origin for session writes.
	const contactsApi = event.route.id === '/api/contacts' || event.route.id === '/api/contacts/[id]';
	const type = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
	if (
		!contactsApi &&
		['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) &&
		(!type ||
			[
				'application/x-www-form-urlencoded',
				'multipart/form-data',
				'text/plain',
				'application/x-sveltekit-formdata'
			].includes(type)) &&
		request.headers.get('origin') !== event.url.origin
	)
		return new Response('Invalid request origin.', { status: 403 });
	const session = event.cookies.get('session');
	if (session) {
		const [user] =
			await sql`select users.id, users.username from sessions join users on users.id=sessions.user_id where token_hash=${digest(session)} and expires_at>now()`;
		if (user) event.locals.user = { id: user.id, username: user.username };
	}
	return resolve(event, {
		transformPageChunk: ({ html }) =>
			html
				.replace('%paraglide.lang%', event.locals.pageLanguage || 'en')
				.replace('%paraglide.dir%', event.locals.pageLanguage ? 'auto' : 'ltr')
	});
};
