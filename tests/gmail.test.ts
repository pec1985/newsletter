import { redirectToGoogle } from '../src/lib/server/gmail-redirect';
import { test, expect, spyOn } from 'bun:test';
import { Gmail, type Metadata } from '../src/lib/server/gmail';
import { isRedirect } from '@sveltejs/kit';
import { classify } from '../src/lib/server/gmail-sync';
import { encrypt } from '../src/lib/server/security';
import { directEmailContent } from '../src/lib/server/direct-email-content';
import { SESv2Client } from '@aws-sdk/client-sesv2';
import { sendEmail } from '../src/lib/server/send-email';

const account = 'me@example.org';
const root = {
	id: 'a',
	gmail_thread: 'one',
	subject: 'Intro',
	recipient: 'user@example.org',
	sent_at: new Date(100)
};
function mail(fields: Record<string, string> = {}, labels: string[] = []): Metadata {
	return {
		id: 'reply',
		threadId: 'one',
		internalDate: '10000',
		labelIds: labels,
		payload: {
			headers: Object.entries({ From: root.recipient, Subject: 'Re: Intro', ...fields }).map(
				([name, value]) => ({ name, value })
			)
		}
	};
}
test('reply matching checks correspondent, thread or RFC references and excludes own mail', () => {
	const check = (m: Metadata) => classify(m, root, account, ['original'], ['<sent@example.org>']);
	expect(check(mail())).toBe('gmail');
	expect(check(mail({ From: 'other@example.org' }))).toBeUndefined();
	expect(check({ ...mail(), threadId: 'other' })).toBeUndefined();
	expect(check({ ...mail({ References: '<sent@example.org>' }), threadId: 'other' })).toBe('gmail');
	expect(check(mail({ From: account, To: root.recipient }, ['SENT']))).toBe('external');
	expect(check({ ...mail(), id: 'original' })).toBeUndefined();
	for (const fields of [
		{ 'Auto-Submitted': 'auto-replied' },
		{ Subject: 'Out of office' },
		{ Subject: 'Re: Automatic reply: Intro' },
		{ 'Content-Type': 'multipart/report' },
		{ From: 'mailer-daemon@example.org' },
		{ Precedence: 'bulk' }
	])
		expect(check(mail({ ...fields, 'In-Reply-To': '<sent@example.org>' }))).toBeUndefined();
	expect(check(mail({}, ['DRAFT']))).toBeUndefined();
});

test('draft versions require an explicit ID and an integer revision', async () => {
	const { draftVersion } = await import('../src/lib/server/direct-email-drafts');
	const form = new FormData();
	const id = crypto.randomUUID();
	form.set('submissionId', id);
	expect(draftVersion(form)).toBeNull();
	for (const bad of ['', '-1', '1.2', '2e2', '2147483648']) {
		form.set('revision', bad);
		expect(draftVersion(form)).toBeNull();
	}
	form.set('revision', '0');
	expect(draftVersion(form)).toEqual({ id, revision: 0 });
});

test('Google OAuth scopes, refresh on expiry and threaded MIME send with tracking', async () => {
	const previous = { ...process.env };
	Object.assign(process.env, {
		APP_ORIGIN: 'https://app.example.org',
		GOOGLE_CLIENT_ID: 'test',
		GOOGLE_CLIENT_SECRET: 'secret',
		SETTINGS_ENCRYPTION_KEY: 'a'.repeat(64)
	});
	const original = globalThis.fetch;
	try {
		let target: URL;
		try {
			redirectToGoogle('state', 'verifier');
			throw new Error('Expected Google OAuth redirect');
		} catch (error) {
			if (!isRedirect(error)) throw error;
			expect(error.status).toBe(303);
			target = new URL(error.location);
		}
		expect(target.origin).toBe('https://accounts.google.com');
		expect(target.pathname).toBe('/o/oauth2/v2/auth');
		const params = target.searchParams;
		expect(params.get('scope')).toBe(
			'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.metadata'
		);
		expect(params.get('redirect_uri')).toBe('https://app.example.org/api/gmail/callback');
		expect(params.get('code_challenge_method')).toBe('S256');
		expect(params.get('access_type')).toBe('offline');
		let refresh = 0,
			send = 0;
		globalThis.fetch = (async (url, init) => {
			if (String(url).endsWith('/token')) {
				expect(String(init?.body)).toContain('refresh_token=private');
				return Response.json({ access_token: 'token' + ++refresh });
			}
			expect(String(url)).toEndWith('/messages/send');
			if (!send++) return new Response('', { status: 401 });
			const payload = JSON.parse(String(init?.body));
			expect(payload.threadId).toBe('one');
			const mime = Buffer.from(payload.raw, 'base64url').toString().replace(/=\r\n/g, '');
			expect(mime).toContain('In-Reply-To: <first@host.org>');
			expect(mime).toContain('References: <first@host.org>');
			expect(mime).toContain('/track/direct/abc/1');
			expect(mime).toContain('Message-ID:');
			return Response.json({ id: 'm', threadId: 'one' });
		}) as typeof fetch;
		const client = new Gmail(account, encrypt('private'));
		const { content } = directEmailContent(
			'Re: Intro',
			'See https://example.org/',
			new URL(process.env.APP_ORIGIN!),
			'abc'
		);
		expect(
			(await client.send('Name', root.recipient, [], content, 'one', ['<first@host.org>'])).id
		).toBe('m');
		expect(refresh).toBe(2);
	} finally {
		globalThis.fetch = original;
		for (const key of [
			'GOOGLE_CLIENT_ID',
			'GOOGLE_CLIENT_SECRET',
			'SETTINGS_ENCRYPTION_KEY',
			'APP_ORIGIN'
		]) {
			if (previous[key] === undefined) delete process.env[key];
			else process.env[key] = previous[key];
		}
	}
});

test('SES sends tracked direct content and preserves CC and reply address', async () => {
	const mock = spyOn(SESv2Client.prototype, 'send').mockResolvedValue({
		MessageId: 'ses-id'
	} as never);
	try {
		const { content } = directEmailContent(
			'Intro',
			'Link https://example.org',
			new URL('https://app.example.org'),
			'abc'
		);
		expect(
			await sendEmail(
				{ senderEmail: account, replyTo: account, awsAccessKey: 'fake', awsSecretKey: 'fake' },
				root.recipient,
				content,
				['cc@example.org']
			)
		).toBe('ses-id');
		expect(mock.mock.calls[0][0].input).toMatchObject({
			ReplyToAddresses: [account],
			Destination: { CcAddresses: ['cc@example.org'] },
			Content: { Simple: content }
		});
	} finally {
		mock.mockRestore();
	}
});

test.if(!!process.env.TEST_DATABASE_URL)(
	'direct email lifecycle in isolated PostgreSQL schema',
	async () => {
		const url = new URL(process.env.TEST_DATABASE_URL!);
		url.searchParams.set('search_path', 'test_direct_' + crypto.randomUUID().replaceAll('-', ''));
		const child = Bun.spawn(['bun', 'tests/fixtures/direct-lifecycle.ts'], {
			env: {
				...process.env,
				DATABASE_URL: url.href,
				SETTINGS_ENCRYPTION_KEY: 'b'.repeat(64),
				APP_ORIGIN: 'https://app.example.org',
				GOOGLE_CLIENT_ID: 'fake',
				GOOGLE_CLIENT_SECRET: 'fake'
			},
			stderr: 'pipe',
			stdout: 'ignore'
		});
		const output = await new Response(child.stderr).text();
		expect(await child.exited, output).toBe(0);
	},
	30000
);
