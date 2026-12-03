import { randomUUID, timingSafeEqual } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { sql } from '#lib/server/db.js';
import { digest } from '#lib/server/security.js';
import { directDraftFields, saveDirectDraft } from '#lib/server/direct-email-drafts.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, url }) => {
	const origin = request.headers.get('origin');
	if (origin !== null && origin !== (URL.parse(process.env.APP_ORIGIN || '')?.origin ?? url.origin))
		return new Response('Invalid origin.', { status: 403 });
	const secret = process.env.MCP_DRAFT_TOKEN;
	const bearer = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') || '')?.[1];
	if (
		!secret ||
		!bearer ||
		!timingSafeEqual(Buffer.from(digest(secret)), Buffer.from(digest(bearer)))
	)
		return new Response('Bearer token required.', {
			status: 401,
			headers: { 'WWW-Authenticate': 'Bearer' }
		});

	const server = new McpServer({ name: 'newsletter-drafts', version: '1.0.0' });
	function created(id: string, path: string) {
		const draft = { id, status: 'draft', url: new URL(path, url).href };
		return { structuredContent: draft, content: [{ type: 'text' as const, text: draft.url }] };
	}
	server.registerTool(
		'create_newsletter_draft',
		{
			description: 'Create a newsletter campaign draft for review in the campaign editor.',
			inputSchema: {
				title: z.string().trim().min(1).max(200),
				subject: z.string().max(500).default(''),
				body: z.string().max(100000).default('').describe('Markdown message before signature')
			}
		},
		async ({ title, subject, body }) => {
			const [campaign] = await sql`insert into campaigns(title,subject,body,status)
			values (${title},${subject},${body},'draft') returning id`;
			return created(campaign.id, `/campaigns/${campaign.id}`);
		}
	);
	server.registerTool(
		'create_direct_email_draft',
		{
			description:
				'Save a direct email for review in the compose screen. Addresses can be added later.',
			inputSchema: directDraftFields
		},
		async (draft) => {
			const id = randomUUID();
			await saveDirectDraft(id, draft);
			return created(id, `/direct-emails/${id}`);
		}
	);
	const transport = new WebStandardStreamableHTTPServerTransport({
		sessionIdGenerator: undefined,
		enableJsonResponse: true
	});
	await server.connect(transport);
	try {
		return await transport.handleRequest(request);
	} finally {
		await server.close();
	}
};
