import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { sql } from './db';
import { deliveryCounts } from './delivery-counts';
import { summarizeDeliveries, type DeliveryCounts } from '../delivery-stats';

function withOpenRate<T extends { opened: number; sent: number }>(metrics: T) {
	return {
		...metrics,
		open_rate_percent: metrics.sent
			? Math.round((metrics.opened / metrics.sent) * 10000) / 100
			: null
	};
}

const pagination = {
	limit: z.number().int().min(1).max(100).default(25),
	offset: z.number().int().min(0).max(2147483647).default(0)
};
const search = {
	query: z.string().trim().max(500).default('').describe('Case-insensitive literal text to find'),
	status: z.string().trim().min(1).max(40).optional().describe('Exact workspace status'),
	...pagination
};
const readOnly = { readOnlyHint: true };
const byId = { id: z.uuid() };

function result(data: Record<string, unknown>) {
	return {
		structuredContent: data,
		content: [{ type: 'text' as const, text: JSON.stringify(data) }]
	};
}
function page(rows: Record<string, unknown>[], limit: number, offset: number) {
	return result({
		items: rows.slice(0, limit),
		nextOffset: rows.length > limit ? offset + limit : null
	});
}
function message(row: Record<string, unknown> | undefined) {
	return row
		? result(row)
		: { isError: true, content: [{ type: 'text' as const, text: 'Email not found.' }] };
}

export function registerEmailReadTools(server: McpServer) {
	const campaigns = sql`id,title,subject,status,source_locale,planned_day::text,scheduled_at,created_at,sent_at`;
	const direct = sql`id,sender,recipient,cc,subject,status,created_at,sent_at,replied_at,reply_source,follow_up_of,coalesce(follow_up_of,id) as conversation_id,provider,open_count,click_count,dismissed_at`;

	server.registerTool(
		'search_newsletters',
		{
			description:
				'Search newsletter titles, subjects and original Markdown across all statuses. Each result includes conversation_id for grouping follow-ups. Omit query to browse history. Use nextOffset for the next page.',
			inputSchema: search,
			annotations: readOnly
		},
		async ({ query, status, limit, offset }) => {
			const rows = await sql`select ${campaigns} from campaigns where true
			${status ? sql`and status=${status}` : sql``}
			${query ? sql`and strpos(lower(concat_ws(chr(10),title,subject,body)),lower(${query}))>0` : sql``}
			order by created_at desc,id desc limit ${limit + 1} offset ${offset}`;
			return page(rows, limit, offset);
		}
	);

	server.registerTool(
		'get_newsletter',
		{
			description:
				'Read one newsletter by campaign ID, including its original subject, language and Markdown body.',
			inputSchema: byId,
			annotations: readOnly
		},
		async ({ id }) => {
			const [row] = await sql`select ${campaigns},body from campaigns where id=${id}`;
			return message(row);
		}
	);

	server.registerTool(
		'get_newsletter_analytics',
		{
			description:
				'Get delivery and engagement totals and a per-language breakdown for one newsletter. Open rate is the percentage of sent deliveries with a tracked open, or null before any sends. Mode local indicates a simulation.',
			inputSchema: byId,
			annotations: readOnly
		},
		async ({ id }) => {
			const rows = await sql<
				(DeliveryCounts & { locale: string | null; title: string; status: string; mode: string })[]
			>`
				select c.title,c.status,c.mode,d.locale,${deliveryCounts}
				from campaigns c left join deliveries d on d.campaign_id=c.id
				where c.id=${id} group by c.id,d.locale order by d.locale`;
			const campaign = rows[0];
			if (!campaign) return message(undefined);
			return result({
				id,
				title: campaign.title,
				status: campaign.status,
				mode: campaign.mode,
				totals: withOpenRate(summarizeDeliveries(rows)),
				locales: rows
					.filter((row) => row.total > 0)
					.map(({ title, status, mode, ...metrics }) => withOpenRate(metrics))
			});
		}
	);

	server.registerTool(
		'list_newsletter_analytics',
		{
			description:
				'Compare newsletter delivery and engagement counts and unique open rates by campaign, newest created first. Filter by status or mode (ses for production sends, local for simulations). Use nextOffset for the next page.',
			inputSchema: {
				...pagination,
				status: search.status,
				mode: z.enum(['local', 'ses']).optional()
			},
			annotations: readOnly
		},
		async ({ status, mode, limit, offset }) => {
			const rows = await sql<
				(DeliveryCounts & {
					id: string;
					title: string;
					status: string;
					mode: string;
					created_at: Date;
					sent_at: Date | null;
				})[]
			>`
				with selected as (
					select id,title,status,mode,created_at,sent_at from campaigns where true
					${status ? sql`and status=${status}` : sql``}
					${mode ? sql`and mode=${mode}` : sql``}
					order by created_at desc,id desc limit ${limit + 1} offset ${offset}
				)
				select c.*,counts.* from selected c cross join lateral (
					select ${deliveryCounts} from deliveries d where d.campaign_id=c.id
				) counts order by c.created_at desc,c.id desc`;
			return page(rows.map(withOpenRate), limit, offset);
		}
	);

	server.registerTool(
		'list_upcoming_newsletters',
		{
			description:
				'List all pending draft and scheduled newsletters in planned send order, including overdue and undated drafts. Use nextOffset for the next page.',
			inputSchema: pagination,
			annotations: readOnly
		},
		async ({ limit, offset }) => {
			const rows =
				await sql`select ${campaigns} from campaigns where status in ('draft','scheduled')
			order by coalesce(scheduled_at,planned_day::timestamptz) nulls last, created_at,id limit ${limit + 1} offset ${offset}`;
			return page(rows, limit, offset);
		}
	);

	server.registerTool(
		'search_direct_emails',
		{
			description:
				'Search direct email subjects, stored bodies and From, To and CC addresses. Each result includes conversation_id for grouping follow-ups. Omit query to browse history. Use nextOffset for the next page.',
			inputSchema: search,
			annotations: readOnly
		},
		async ({ query, status, limit, offset }) => {
			const rows = await sql`select ${direct} from direct_emails where deleted_at is null
			${status ? sql`and status=${status}` : sql``}
			${query ? sql`and strpos(lower(concat_ws(chr(10),subject,sender,recipient,array_to_string(cc,','),draft_body,body_html)),lower(${query}))>0` : sql``}
			order by created_at desc,id desc limit ${limit + 1} offset ${offset}`;
			return page(rows, limit, offset);
		}
	);

	server.registerTool(
		'get_direct_email',
		{
			description:
				'Read a direct email by ID. body is original Markdown and body_html is the saved send preview. Older emails may lack either or both. For draft edits, pass revision to update_direct_email_draft.',
			inputSchema: byId,
			annotations: readOnly
		},
		async ({ id }) => {
			const [row] =
				await sql`select ${direct},revision,draft_body as body,body_html from direct_emails where id=${id} and deleted_at is null`;
			if (row)
				row.follow_ups =
					await sql`select ${direct} from direct_emails where follow_up_of=${row.conversation_id} and deleted_at is null order by created_at`;
			return message(row);
		}
	);

	server.registerTool(
		'list_direct_email_drafts',
		{
			description:
				'List direct email drafts newest first, without bodies. Filter by exact primary recipient (case-insensitive). Pass nextCursor as cursor to continue.',
			inputSchema: z.strictObject({
				recipient: z.string().trim().max(254).pipe(z.email()).optional(),
				limit: z.number().int().min(1).max(50).default(20),
				cursor: z
					.string()
					.max(64)
					.transform((value) => value.split('/'))
					.pipe(z.tuple([z.iso.datetime({ precision: 6 }), z.uuid()]))
					.optional()
			}),
			annotations: readOnly
		},
		async ({ recipient, limit, cursor }) => {
			// Preserve PostgreSQL microseconds across pages, including ties on created_at.
			const rows = await sql`select id, recipient, subject, status,
				to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "createdAt"
				from direct_emails where status='draft' and deleted_at is null
				${recipient ? sql`and lower(recipient)=lower(${recipient})` : sql``}
				${cursor ? sql`and (created_at,id)<(${cursor[0]}::timestamptz,${cursor[1]}::uuid)` : sql``}
				order by created_at desc, id desc limit ${limit + 1}`;
			const last = rows[limit - 1];
			return result({
				drafts: rows.slice(0, limit),
				nextCursor: rows.length > limit ? `${last.createdAt}/${last.id}` : null
			});
		}
	);

	server.registerTool(
		'list_upcoming_direct_emails',
		{
			description:
				'List all unsent direct email drafts, newest first. Direct emails have no scheduled send time. Use nextOffset for the next page.',
			inputSchema: pagination,
			annotations: readOnly
		},
		async ({ limit, offset }) => {
			const rows =
				await sql`select ${direct} from direct_emails where deleted_at is null and status='draft'
			order by created_at desc,id desc limit ${limit + 1} offset ${offset}`;
			return page(rows, limit, offset);
		}
	);
}
