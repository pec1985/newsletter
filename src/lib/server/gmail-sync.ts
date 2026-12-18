import { sql } from './db';
import { Gmail, gmail, GoogleError, header, type Metadata } from './gmail';
import { stopFollowUps } from './direct-replies';
import addressparser from 'nodemailer/lib/addressparser/index.js';

function addresses(value: string) {
	return addressparser(value, { flatten: true }).map((a) => a.address?.toLowerCase());
}
export function normalizedSubject(subject: string) {
	return subject
		.trim()
		.replace(/^(?:(?:re|aw|sv|res)\s*:\s*)+/i, '')
		.trim()
		.toLowerCase();
}
export function automatic(m: Metadata) {
	const auto = header(m, 'Auto-Submitted');
	return Boolean(
		(auto && !/^no\b/i.test(auto)) ||
		header(m, 'X-Autoreply') ||
		header(m, 'X-Autorespond') ||
		/^(bulk|list|junk)/i.test(header(m, 'Precedence')) ||
		/multipart\/report/i.test(header(m, 'Content-Type')) ||
		/mailer-daemon|postmaster@/i.test(header(m, 'From')) ||
		header(m, 'Return-Path') === '<>' ||
		/^(automatic reply|auto.?reply|out of (the )?office|delivery status notification|undeliverable|respuesta automática|fuera de la oficina|abwesenheit)/i.test(
			header(m, 'Subject')
		)
	);
}
function references(m: Metadata): string[] {
	return (header(m, 'In-Reply-To') + ' ' + header(m, 'References')).match(/<[^<>\s]+>/g) ?? [];
}
type Root = { id: string; gmail_thread: string; recipient: string; sent_at: Date; subject: string };
export function classify(m: Metadata, root: Root, account: string, ids: string[], refs: string[]) {
	if (
		!m.internalDate ||
		+m.internalDate < root.sent_at.getTime() - 1000 ||
		ids.includes(m.id) ||
		m.labelIds?.includes('DRAFT') ||
		automatic(m)
	)
		return;
	const matched = references(m).some((ref) => refs.includes(ref));
	if (
		!matched &&
		(root.gmail_thread !== m.threadId ||
			normalizedSubject(header(m, 'Subject')) !== normalizedSubject(root.subject))
	)
		return;
	const from = addresses(header(m, 'From'));
	if (m.labelIds?.includes('SENT') || from.includes(account))
		return addresses(header(m, 'To')).includes(root.recipient.toLowerCase())
			? 'external'
			: undefined;
	if (from.includes(root.recipient.toLowerCase())) return 'gmail';
}

export async function checkThread(client: Gmail, id: string, extra: Metadata[] = []) {
	const [root] = await sql<
		Root[]
	>`select id,gmail_thread,recipient,sent_at,subject from direct_emails
		where id=${id} and gmail_account=${client.email} and gmail_thread is not null and deleted_at is null`;
	if (!root) return false;
	const messages = await client.thread(root.gmail_thread);
	const sent =
		await sql`select id,provider_id,message_id,status from direct_emails where id=${id} or follow_up_of=${id}`;
	if (sent.some((row) => row.status === 'sending')) throw new Error('Pending send');
	const ids = sent.map((row) => row.provider_id);
	const originalId = sent.find((r) => r.id === id)?.provider_id;
	if (!messages.some((m) => m.id === originalId)) throw new GoogleError(404);
	if (
		messages.some(
			(m) =>
				!m.id ||
				!m.internalDate ||
				(!ids.includes(m.id) && !m.labelIds?.includes('DRAFT') && !header(m, 'From'))
		)
	)
		throw new GoogleError(502);
	await sql`update direct_emails set thread_unavailable=false where id=${id} and thread_unavailable`;
	const refs = sent.map((row) => row.message_id);
	for (const m of messages) {
		const row = sent.find((s) => s.provider_id === m.id);
		const actual = header(m, 'Message-ID');
		if (row && actual && actual !== row.message_id) {
			await sql`update direct_emails set message_id=${actual} where id=${row.id}`;
			refs.push(actual);
		}
	}
	for (const m of [...messages, ...extra].sort((a, b) => +a.internalDate - +b.internalDate)) {
		const kind = classify(m, root, client.email, ids, refs);
		if (kind) await stopFollowUps(id, kind, new Date(+m.internalDate));
		if (kind === 'gmail') return false;
	}
	return true;
}
async function changes(client: Gmail, start: string) {
	const added = new Map<string, string>();
	let page = '',
		cursor = '';
	do {
		const response = await client.api(
			'history?' +
				new URLSearchParams({
					startHistoryId: start,
					historyTypes: 'messageAdded',
					...(page ? { pageToken: page } : {})
				})
		);
		for (const event of response.history ?? [])
			for (const { message } of event.messagesAdded ?? []) added.set(message.id, message.threadId);
		page = response.nextPageToken;
		cursor = response.historyId;
	} while (page);
	if (!cursor) throw new GoogleError(502);
	return { cursor, added };
}

async function reconcile(client: Gmail, page: string | null) {
	const rows =
		await sql`select id,recipient,subject,created_at,message_id from direct_emails where status='sent' and sent_at is null
		and follow_up_of is null and deleted_at is null and replied_at is null`;
	let next: string | null = null;
	if (rows.length) {
		const result = await client.api(
			'messages?maxResults=50' + (page ? '&pageToken=' + encodeURIComponent(page) : '')
		);
		for (const { id } of result.messages ?? []) {
			const m = await client.message(id);
			if (!m) continue;
			if (automatic(m) || m.labelIds?.some((l) => l === 'DRAFT' || l === 'SENT')) continue;
			const from = addresses(header(m, 'From'));
			const matches = rows.filter(
				(r) =>
					from.includes(r.recipient.toLowerCase()) &&
					+m.internalDate > r.created_at.getTime() &&
					normalizedSubject(header(m, 'Subject')) === normalizedSubject(r.subject)
			);
			for (const match of matches) {
				const date = new Date(+m.internalDate);
				if (matches.length === 1 && match.message_id && references(m).includes(match.message_id))
					await stopFollowUps(match.id, 'gmail', date);
				else
					await sql`update direct_emails set candidate_at=${date} where id=${match.id} and replied_at is null and candidate_at is null`;
			}
		}
		next = result.nextPageToken ?? null;
	}
	await sql`update gmail_connection set page_token=${next},reconciled_at=case when ${next}::text is null then now() end where email=${client.email}`;
}

export async function syncGmail() {
	const client = await gmail();
	if (!client) return null;
	const [connection] =
		await sql`select history_id,reconcile_at,reconciled_at,page_token from gmail_connection where email=${client.email}`;
	if (!connection) return null;
	try {
		let delta;
		if (connection.history_id) {
			try {
				delta = await changes(client, connection.history_id);
			} catch (e) {
				if (!(e instanceof GoogleError && e.status === 404)) throw e;
			}
		}
		const cursor = delta?.cursor || (await client.api('profile')).historyId;
		if (!cursor) throw new GoogleError(502);
		const roots =
			await sql`select id,gmail_thread from direct_emails where gmail_account=${client.email} and follow_up_of is null
			and status='sent' and deleted_at is null and reply_source is distinct from 'gmail'`;
		const affected = new Map<string, Metadata[]>();
		if (!delta) for (const r of roots) affected.set(r.id, []);
		else
			for (const [id, thread] of delta.added) {
				const rows = roots.filter((r) => r.gmail_thread === thread);
				if (rows.length) {
					for (const r of rows) if (!affected.has(r.id)) affected.set(r.id, []);
					continue;
				}
				if (!roots.length) break;
				const m = await client.message(id);
				if (!m) continue;
				const refs = references(m);
				if (!refs.length) continue;
				const matches =
					await sql`select coalesce(follow_up_of,id) as root from direct_emails where gmail_account=${client.email} and message_id in ${sql(refs)}`;
				for (const r of matches) affected.set(r.root, [...(affected.get(r.root) ?? []), m]);
			}
		for (const [id, extra] of affected) {
			try {
				await checkThread(client, id, extra);
			} catch (e) {
				if (!(e instanceof GoogleError && e.status === 404)) throw e;
				await sql`update direct_emails set thread_unavailable=true where id=${id}`;
			}
		}
		await sql`update gmail_connection set history_id=${cursor},synced_at=now(),problem=null where email=${client.email}`;
		if (connection.reconcile_at && !connection.reconciled_at)
			await reconcile(client, connection.page_token);
		return client;
	} catch (e) {
		await sql`update gmail_connection set problem=${e instanceof GoogleError ? e.message : 'Gmail synchronization failed. Check connectivity and reconnect if necessary.'} where email=${client.email}`;
		return null;
	}
}
