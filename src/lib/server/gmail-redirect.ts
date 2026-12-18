import { redirect } from '@sveltejs/kit';
import { googleAuthorizationUrl } from './gmail';

export function redirectToGoogle(state: string, verifier: string) {
	redirect(303, googleAuthorizationUrl(state, verifier), {
		external: ['https://accounts.google.com']
	});
}
