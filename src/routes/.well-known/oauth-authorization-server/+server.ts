import { requireConfig, scope } from '#lib/server/mcp-oauth.js';
export async function GET() {
	const { issuer, secret } = await requireConfig();
	return Response.json({
		issuer,
		authorization_response_iss_parameter_supported: true,
		authorization_endpoint: issuer + '/oauth/authorize',
		token_endpoint: issuer + '/oauth/token',
		response_types_supported: ['code'],
		grant_types_supported: ['authorization_code'],
		code_challenge_methods_supported: ['S256'],
		scopes_supported: [scope],
		token_endpoint_auth_methods_supported: secret
			? ['client_secret_basic', 'client_secret_post']
			: ['none']
	});
}
