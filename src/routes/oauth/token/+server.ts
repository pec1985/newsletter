import { requireConfig, challenge, writeScope, validSecret } from '#lib/server/mcp-oauth.js';
import { sql } from '#lib/server/db.js';
import { digest, token } from '#lib/server/security.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const config = await requireConfig();
	const headers = { 'Cache-Control': 'no-store', Pragma: 'no-cache' };
	const reject = (error: string, status = 400) => Response.json({ error }, { status, headers });
	if (
		request.headers.get('content-type')?.split(';')[0].trim() !==
		'application/x-www-form-urlencoded'
	)
		return reject('invalid_request');
	const p = new URLSearchParams(await request.text());
	let client = p.get('client_id');
	let secret = p.get('client_secret');
	const auth = request.headers.get('authorization');
	if (auth) {
		if (!/^Basic /i.test(auth) || secret !== null) return reject('invalid_client', 401);
		const pair = Buffer.from(auth.slice(6), 'base64').toString();
		const sep = pair.indexOf(':');
		if (sep < 0) return reject('invalid_client', 401);
		try {
			const basicClient = decodeURIComponent(pair.slice(0, sep).replace(/\+/g, ' '));
			if (client !== null && client !== basicClient) return reject('invalid_client', 401);
			client = basicClient;
			secret = decodeURIComponent(pair.slice(sep + 1).replace(/\+/g, ' '));
		} catch {
			return reject('invalid_client', 401);
		}
	}
	if (
		client !== config.client ||
		(config.secret ? !validSecret(secret ?? '', config.secret) : secret !== null)
	)
		return reject('invalid_client', 401);
	if (p.get('grant_type') !== 'authorization_code') return reject('unsupported_grant_type');
	if (p.getAll('resource').some((resource) => resource !== config.resource))
		return reject('invalid_target');
	const verifier = p.get('code_verifier') || '';
	const code = p.get('code') || '';
	if (
		p.get('redirect_uri') !== config.callback ||
		!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
		!/^[a-f0-9]{64}$/.test(code)
	)
		return reject('invalid_grant');
	const access = 'mcp_at_' + token();
	const [grant] =
		await sql`update mcp_oauth_grants set code_hash=null, access_hash=${digest(access)}, expires_at=case when scope is null then now()+interval '1 hour' else 'infinity'::timestamptz end
	where code_hash=${digest(code)} and expires_at>now() and challenge=${challenge(verifier)} and client_id=${client} and redirect_uri=${config.callback} and resource=${config.resource} returning scope`;
	if (!grant) return reject('invalid_grant');
	return Response.json(
		{
			access_token: access,
			token_type: 'Bearer',
			scope: grant.scope ?? writeScope,
			...(grant.scope === null ? { expires_in: 3600 } : {})
		},
		{ headers }
	);
};
