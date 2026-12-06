import { requireConfig, scopes } from '#lib/server/mcp-oauth.js';
export async function GET() {
	const { resource, issuer } = await requireConfig();
	return Response.json({
		resource,
		authorization_servers: [issuer],
		scopes_supported: scopes,
		bearer_methods_supported: ['header']
	});
}
