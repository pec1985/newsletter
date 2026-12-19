import { error, redirect } from '@sveltejs/kit';
import { requireConfig, requestedScope, readScope, writeScope } from '#lib/server/mcp-oauth.js';
import { escapeHtml } from '#lib/email.js';
import { sql } from '#lib/server/db.js';
import { digest, token } from '#lib/server/security.js';
import type { RequestHandler } from './$types';

async function authorization(url: URL) {
	const config = await requireConfig();
	const p = url.searchParams;
	if (p.get('client_id') !== config.client || p.get('redirect_uri') !== config.callback)
		error(400, 'Unknown client or callback.');
	const scope = requestedScope(p.get('scope'));
	const challenge = p.get('code_challenge') || '';
	if (
		p.get('response_type') !== 'code' ||
		p.get('code_challenge_method') !== 'S256' ||
		!/^[-_A-Za-z0-9]{43}$/.test(challenge) ||
		!scope ||
		p.getAll('resource').some((resource) => resource !== config.resource)
	)
		error(400, 'Expected an authorization request with S256 PKCE for this MCP server.');
	return { ...config, challenge, scope };
}
export const GET: RequestHandler = async ({ url, locals }) => {
	const { client, callback, scope } = await authorization(url);
	if (!locals.user)
		redirect(303, '/login?next=' + encodeURIComponent('/oauth/authorize' + url.search));
	return new Response(
		`<!doctype html><html lang="en"><meta charset="utf-8"><title>Authorize newsletter workspace access</title>
	<h1>Allow ${escapeHtml(client)} to access this workspace?</h1>
	<p>This approval does not expire. It allows the client to ${[
		scope.split(' ').includes(readScope) &&
			'search and read newsletter and direct email content, recipients, upcoming messages, and newsletter analytics',
		scope.split(' ').includes(writeScope) && 'create and delete newsletter and direct email drafts'
	]
		.filter(Boolean)
		.join(' and ')}. After approval, you will return to ${escapeHtml(new URL(callback).host)}.</p>
	<form method="post"><button name="decision" value="allow">Allow</button> <button name="decision" value="deny">Deny</button></form></html>`,
		{
			headers: {
				'Content-Type': 'text/html; charset=utf-8',
				'Cache-Control': 'no-store',
				'Referrer-Policy': 'same-origin',
				'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'"
			}
		}
	);
};
export const POST: RequestHandler = async ({ url, locals, request }) => {
	const { callback, resource, client, challenge, issuer, scope } = await authorization(url);
	if (!locals.user || request.headers.get('origin') !== url.origin) error(403);
	const target = new URL(callback);
	target.searchParams.set('iss', issuer);
	const decision = (await request.formData()).get('decision');
	if (decision === 'allow') {
		const code = token();
		await sql.begin(async (tx) => {
			await tx`delete from mcp_oauth_grants where expires_at <= now()`;
			await tx`insert into mcp_oauth_grants(code_hash,challenge,client_id,redirect_uri,resource,user_id,scope,expires_at)
				values(${digest(code)},${challenge},${client},${callback},${resource},${locals.user!.id},${scope},now()+interval '5 minutes')`;
		});
		target.searchParams.set('code', code);
	} else if (decision === 'deny') target.searchParams.set('error', 'access_denied');
	else error(400);
	const state = url.searchParams.get('state');
	if (state !== null) target.searchParams.set('state', state);
	return new Response(null, {
		status: 303,
		headers: {
			Location: target.href,
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'no-referrer'
		}
	});
};
