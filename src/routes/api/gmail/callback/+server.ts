import { redirect } from '@sveltejs/kit';
import { connect } from '#lib/server/gmail.js';
import { digest } from '#lib/server/security.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url, cookies }) => {
	const verifier = cookies.get('google_verifier');
	cookies.delete('google_verifier', { path: '/api/gmail/callback' });
	const code = url.searchParams.get('code');
	if (
		!locals.user ||
		!code ||
		!verifier ||
		url.searchParams.get('state') !== digest(verifier + cookies.get('session'))
	)
		redirect(303, '/settings/gmail?google=denied');
	try {
		await connect(code, verifier);
	} catch {
		redirect(303, '/settings/gmail?google=failed');
	}
	redirect(303, '/settings/gmail');
};
