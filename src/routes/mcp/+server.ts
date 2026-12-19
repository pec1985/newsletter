import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { sql } from '#lib/server/db.js';
import {
	metadataPath,
	activeConfig,
	defaultScope,
	writeScope,
	readScope,
	accessTokenScope
} from '#lib/server/mcp-oauth.js';
import { authenticateApiKey } from '#lib/server/api-keys.js';
import { deleteNewsletterDraft } from '#lib/server/newsletter-drafts.js';
import {
	deleteDirectDraft,
	directDraftFields,
	saveDirectDraft
} from '#lib/server/direct-email-drafts.js';
import { registerEmailReadTools } from '#lib/server/mcp-email-tools.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, url }) => {
	const origin = request.headers.get('origin');
	if (origin !== null && origin !== (URL.parse(process.env.APP_ORIGIN || '')?.origin ?? url.origin))
		return new Response('Invalid origin.', { status: 403 });
	const authorization = request.headers.get('authorization');
	const access = /^Bearer (mcp_at_\S+)$/i.exec(authorization ?? '')?.[1];
	const granted = access
		? await accessTokenScope(access)
		: (await authenticateApiKey(authorization))
			? defaultScope
			: null;
	if (!granted) {
		const config = await activeConfig();
		return new Response('A valid bearer credential is required.', {
			status: 401,
			headers: {
				'WWW-Authenticate': config
					? `Bearer resource_metadata="${config.issuer}${metadataPath}", scope="${defaultScope}"`
					: 'Bearer'
			}
		});
	}

	const server = new McpServer({ name: 'newsletter-drafts', version: '1.0.0' });
	function created(id: string, path: string) {
		const draft = { id, status: 'draft', url: new URL(path, url).href };
		return { structuredContent: draft, content: [{ type: 'text' as const, text: draft.url }] };
	}
	if (granted.split(' ').includes(readScope)) registerEmailReadTools(server);
	if (granted.split(' ').includes(writeScope)) {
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
					'Draft a direct email with a subject, one To recipient, CC recipients, and a Markdown body for review.',
				inputSchema: {
					...directDraftFields,
					to: z.string().trim().max(254).optional().describe('Primary recipient email address'),
					recipient: directDraftFields.recipient.describe('Legacy alias for to'),
					cc: z
						.union([z.array(z.email().max(254)).max(49), directDraftFields.cc])
						.optional()
						.describe('CC email addresses as an array, or a comma-separated string')
				}
			},
			async ({ to, recipient, cc, ...draft }) => {
				if (to && recipient && to !== recipient)
					return {
						isError: true,
						content: [{ type: 'text', text: 'Provide one primary recipient using to.' }]
					};
				const id = randomUUID();
				await saveDirectDraft(id, {
					...draft,
					recipient: to || recipient,
					cc: Array.isArray(cc) ? cc.join(', ') : (cc ?? '')
				});
				return created(id, `/direct-emails/${id}`);
			}
		);
		const deletion = {
			inputSchema: { id: z.uuid() },
			annotations: { readOnlyHint: false, destructiveHint: true }
		};
		function deletionResult(id: string, failure?: string) {
			if (failure) return { isError: true, content: [{ type: 'text' as const, text: failure }] };
			return {
				structuredContent: { id, status: 'deleted' },
				content: [{ type: 'text' as const, text: `Deleted draft ${id}.` }]
			};
		}
		server.registerTool(
			'delete_newsletter_draft',
			{
				...deletion,
				description:
					'Permanently delete a newsletter draft and its prepared versions by campaign ID. Campaigns with delivery records cannot be deleted.'
			},
			async ({ id }) => deletionResult(id, (await deleteNewsletterDraft(id))?.message)
		);
		server.registerTool(
			'delete_direct_email_draft',
			{
				...deletion,
				description:
					'Soft-delete a direct email draft by ID. Follow-ups cannot be deleted with this tool.'
			},
			async ({ id }) =>
				deletionResult(
					id,
					(await deleteDirectDraft(id))
						? undefined
						: 'Direct email draft unavailable or ineligible for deletion.'
				)
		);
	}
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
