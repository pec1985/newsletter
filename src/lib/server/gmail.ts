import { redirect } from '@sveltejs/kit';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { createHash, randomUUID } from 'node:crypto';
import type { Message } from '@aws-sdk/client-sesv2';
import { encrypt, decrypt } from './security';
import { sql } from './db';

const scopes = ['gmail.send', 'gmail.metadata'].map(
	(scope) => 'https://www.googleapis.com/auth/' + scope
);
const base = 'https://gmail.googleapis.com/gmail/v1/users/me/';
export const configured = () =>
	Boolean(
		process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.APP_ORIGIN
	);
const callback = () => new URL('/api/gmail/callback', process.env.APP_ORIGIN).href;
export function redirectToGoogle(state: string, verifier: string) {
	const location =
		'https://accounts.google.com/o/oauth2/v2/auth?' +
		new URLSearchParams({
			client_id: process.env.GOOGLE_CLIENT_ID!,
			redirect_uri: callback(),
			response_type: 'code',
			scope: scopes.join(' '),
			access_type: 'offline',
			prompt: 'consent',
			state,
			code_challenge_method: 'S256',
			code_challenge: createHash('sha256').update(verifier).digest('base64url')
		});
	redirect(303, location, { external: ['https://accounts.google.com'] });
}
export class GoogleError extends Error {
	constructor(public status: number) {
		super(
			status === 400 || status === 401 || status === 403
				? 'Google rejected the request. Reconnect Gmail and grant both permissions.'
				: 'Gmail is unavailable. Try again later.'
		);
	}
}
async function grant(fields: Record<string, string>) {
	if (!configured()) throw new Error('Google OAuth is not configured.');
	const response = await fetch('https://oauth2.googleapis.com/token', {
		method: 'POST',
		signal: AbortSignal.timeout(15000),
		body: new URLSearchParams({
			client_id: process.env.GOOGLE_CLIENT_ID!,
			client_secret: process.env.GOOGLE_CLIENT_SECRET!,
			...fields
		})
	});
	if (!response.ok) throw new GoogleError(response.status);
	const result = await response.json();
	if (
		!result.access_token ||
		(result.scope && !scopes.every((scope) => result.scope.split(' ').includes(scope)))
	)
		throw new GoogleError(403);
	return result;
}
export async function connect(code: string, verifier: string) {
	const tokens = await grant({
		grant_type: 'authorization_code',
		code,
		code_verifier: verifier,
		redirect_uri: callback()
	});
	if (!tokens.refresh_token) throw new GoogleError(401);
	const profile = await fetch(base + 'profile', {
		headers: { Authorization: 'Bearer ' + tokens.access_token },
		signal: AbortSignal.timeout(15000)
	});
	if (!profile.ok) throw new GoogleError(profile.status);
	const { emailAddress, historyId } = await profile.json();
	if (!emailAddress) throw new GoogleError(403);
	await sql`insert into gmail_connection(email,refresh_token,history_id) values(${emailAddress.toLowerCase()},${encrypt(tokens.refresh_token)},${historyId ?? null})
		on conflict(id) do update set email=excluded.email,refresh_token=excluded.refresh_token,history_id=excluded.history_id,scan_failed=false,
		synced_at=null,problem=null,reconcile_at=null,page_token=null,reconciled_at=null`;
}
export async function gmailStatus() {
	const [row] = await sql<
		{
			email: string;
			synced_at: Date | null;
			problem: string | null;
			reconcile_at: Date | null;
			reconciled_at: Date | null;
			scan_failed: boolean;
		}[]
	>`select email,synced_at,problem,reconcile_at,reconciled_at,scan_failed from gmail_connection`;
	return row ?? null;
}
export type Metadata = {
	id: string;
	threadId: string;
	internalDate: string;
	labelIds?: string[];
	payload?: { headers?: { name: string; value: string }[] };
};
export const header = (message: Metadata, name: string) =>
	message.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
const fields = [
	'From',
	'To',
	'Subject',
	'Message-ID',
	'In-Reply-To',
	'References',
	'Auto-Submitted',
	'X-Autoreply',
	'X-Autorespond',
	'Precedence',
	'Content-Type',
	'Return-Path'
];
const metadata = '?format=metadata&' + fields.map((name) => 'metadataHeaders=' + name).join('&');

export class Gmail {
	private access = '';
	private expires = 0;
	constructor(
		readonly email: string,
		private encrypted: string
	) {}
	async authenticate() {
		if (Date.now() < this.expires) return;
		const tokens = await grant({
			grant_type: 'refresh_token',
			refresh_token: decrypt(this.encrypted)
		});
		this.access = tokens.access_token;
		this.expires = Date.now() + ((tokens.expires_in || 3600) - 60) * 1000;
	}
	async api(path: string, body?: object) {
		for (let attempt = 0; ; attempt++) {
			await this.authenticate();
			const response = await fetch(base + path, {
				method: body ? 'POST' : 'GET',
				headers: { Authorization: 'Bearer ' + this.access, 'Content-Type': 'application/json' },
				body: body ? JSON.stringify(body) : undefined,
				signal: AbortSignal.timeout(20000)
			});
			if (response.status === 401 && !attempt) {
				this.expires = 0;
				continue;
			}
			if (!response.ok) throw new GoogleError(response.status);
			return response.json();
		}
	}
	async thread(id: string): Promise<Metadata[]> {
		const { messages } = await this.api('threads/' + encodeURIComponent(id) + metadata);
		if (!messages?.length) throw new GoogleError(404);
		return messages;
	}
	async message(id: string): Promise<Metadata | null> {
		try {
			return await this.api('messages/' + encodeURIComponent(id) + metadata);
		} catch (error) {
			if (error instanceof GoogleError && error.status === 404) return null;
			throw error;
		}
	}
	async send(
		name: string,
		to: string,
		cc: string[],
		content: Message,
		threadId?: string,
		references: string[] = []
	) {
		const messageId = '<' + randomUUID() + '@' + new URL(process.env.APP_ORIGIN!).hostname + '>';
		const mime = await new MailComposer({
			from: { name: name || '', address: this.email },
			to,
			cc,
			subject: content.Subject?.Data,
			messageId,
			inReplyTo: references.at(-1),
			references,
			html: content.Body?.Html?.Data,
			text: content.Body?.Text?.Data,
			disableFileAccess: true,
			disableUrlAccess: true
		})
			.compile()
			.build();
		const result = await this.api('messages/send', { raw: mime.toString('base64url'), threadId });
		if (!result.id || !result.threadId) throw new GoogleError(502);
		return { id: result.id as string, thread: result.threadId as string, messageId };
	}
}
export async function gmail() {
	const [row] = await sql`select email,refresh_token from gmail_connection`;
	return row ? new Gmail(row.email, row.refresh_token) : null;
}
