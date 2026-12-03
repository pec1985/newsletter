import { error, redirect } from '@sveltejs/kit';
import { requireConfig, scope } from '#lib/server/mcp-oauth.js';
import { escapeHtml } from '#lib/email.js';
import { sql } from '#lib/server/db.js';
import { digest, token } from '#lib/server/security.js';
import type { RequestHandler } from './$types';

async function authorization(url: URL) {
	const config = await requireConfig();
	const p = url.searchParams;
	if (p.get('client_id') !== config.client || p.get('redirect_uri') !== config.callback)
		error(400, 'Unknown client or callback.');
	const challenge = p.get('code_challenge') || '';
	if (
		p.get('response_type') !== 'code' ||
		p.get('code_challenge_method') !== 'S256' ||
		!/^[-_A-Za-z0-9]{43}$/.test(challenge) ||
		(p.get('scope') ?? scope) !== scope ||
		p.getAll('resource').some((resource) => resource !== config.resource)
	)
		error(400, 'Expected a draft authorization request with S256 PKCE for this MCP server.');
	return { ...config, challenge };
}
export const GET: RequestHandler = async ({ url, locals }) => {
	const { client, callback } = await authorization(url);
	if (!locals.user)
		redirect(303, '/login?next=' + encodeURIComponent('/oauth/authorize' + url.search));
	return new Response(
		`<!doctype html><html lang="en"><meta charset="utf-8"><title>Authorize newsletter drafts</title>
	<h1>Allow ${escapeHtml(client)} to create drafts?</h1>
	<p>This grants one hour of access to create newsletter and direct email drafts in this workspace. After approval, you will return to ${escapeHtml(new URL(callback).host)}.</p>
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
	const { callback, resource, client, challenge, issuer } = await authorization(url);
	if (!locals.user || request.headers.get('origin') !== url.origin) error(403);
	const target = new URL(callback);
	target.searchParams.set('iss', issuer);
	const decision = (await request.formData()).get('decision');
	if (decision === 'allow') {
		const code = token();
		await sql.begin(async (tx) => {
			await tx`delete from mcp_oauth_grants where expires_at <= now()`;
			await tx`insert into mcp_oauth_grants(code_hash,challenge,client_id,redirect_uri,resource,user_id,expires_at)
				values(${digest(code)},${challenge},${client},${callback},${resource},${locals.user!.id},now()+interval '5 minutes')`;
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
