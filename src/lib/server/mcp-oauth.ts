import { createHash, timingSafeEqual } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { sql } from './db';
import { digest } from './security';

export const writeScope = 'drafts:write';
export const readScope = 'emails:read';
export const scopes = [writeScope, readScope];
export const defaultScope = scopes.join(' ');

export function requestedScope(value: string | null) {
	const requested = (value ?? defaultScope).split(' ');
	if (requested.some((item) => !scopes.includes(item))) return null;
	return scopes.filter((item) => requested.includes(item)).join(' ');
}
export const metadataPath = '/.well-known/oauth-protected-resource/mcp';

export function endpoint(value: string) {
	const url = new URL(value);
	if (
		url.username ||
		url.password ||
		url.hash ||
		(url.protocol !== 'https:' &&
			!(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
	)
		throw new Error('OAuth endpoints require HTTPS or a loopback HTTP address.');
	return url;
}
export function defaultCallback() {
	return process.env.MCP_OAUTH_REDIRECT_URI || '';
}
export function oauthConfig(callback = defaultCallback()) {
	if (!callback || !process.env.APP_ORIGIN) return null;
	endpoint(callback);
	const issuer = endpoint(process.env.APP_ORIGIN || '').origin;
	return {
		issuer,
		resource: issuer + '/mcp',
		callback,
		client: process.env.MCP_OAUTH_CLIENT_ID || 'newsletter-mcp',
		secret: process.env.MCP_OAUTH_CLIENT_SECRET
	};
}
export async function activeConfig() {
	if (!process.env.APP_ORIGIN) return null;
	const [row] = await sql`select value->>'mcpOAuthCallback' as callback from settings where id=1`;
	return oauthConfig(row?.callback || defaultCallback());
}
export async function requireConfig() {
	return (await activeConfig()) ?? error(404, 'MCP OAuth is not configured.');
}
export function validSecret(value: string, expected: string) {
	return timingSafeEqual(Buffer.from(digest(value)), Buffer.from(digest(expected)));
}
export function challenge(verifier: string) {
	return createHash('sha256').update(verifier).digest('base64url');
}
export async function accessTokenScope(value: string) {
	const config = await activeConfig();
	if (!config || !/^mcp_at_[a-f0-9]{64}$/.test(value)) return null;
	const [grant] =
		await sql`select coalesce(scope, 'drafts:write') as scope from mcp_oauth_grants where access_hash=${digest(value)} and expires_at>now() and resource=${config.resource} and client_id=${config.client} and redirect_uri=${config.callback}`;
	return grant ? String(grant.scope) : null;
}
