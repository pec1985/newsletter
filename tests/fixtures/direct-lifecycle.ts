import assert from 'node:assert/strict';
import { sql } from '../../src/lib/server/db';
import { migrateDirectEmails } from '../../src/lib/server/direct-email-schema';
import { migrateAiUsage } from '../../src/lib/server/ai-usage-schema';
import { encrypt } from '../../src/lib/server/security';
import { createFollowUp, processFollowUps } from '../../src/lib/server/direct-follow-ups';
import { stopFollowUps, undoReply } from '../../src/lib/server/direct-replies';
import { conversations } from '../../src/lib/server/direct-conversations';
import { connect } from '../../src/lib/server/gmail';
import { syncGmail } from '../../src/lib/server/gmail-sync';
import { sendDirect } from '../../src/lib/server/send-direct';
import { GET as open } from '../../src/routes/track/direct/[token]/+server';
import { GET as click } from '../../src/routes/track/direct/[token]/[link]/+server';

const schema = new URL(process.env.DATABASE_URL!).searchParams.get('search_path')!;
assert.match(schema, /^test_direct_[a-f0-9]{32}$/);
await sql`create schema ${sql(schema)}`;
try {
	assert.equal((await sql`select current_schema() as name`)[0].name, schema);
	await sql`create table settings(id integer primary key,value jsonb);create table campaigns(id uuid primary key)`.simple();
	await migrateAiUsage();
	await migrateDirectEmails();
	const recipient = 'reader@example.org',
		account = 'me@example.org';
	const oldToken = 'a'.repeat(64);
	const [old] =
		await sql`insert into direct_emails(id,token,status,recipient,subject,links,created_at,first_opened_at,click_count)
		values(gen_random_uuid(),${oldToken},'sent',${recipient},'Old',array['https://example.org'],now()-interval '30 days',now(),4) returning id`;
	await migrateDirectEmails();
	const params = { token: oldToken, link: '1' };
	await open({ params } as never);
	await click({ params } as never);
	const [legacy] = await sql`select * from (${conversations}) c where id=${old.id}`;
	assert.equal(legacy.state, 'Reply status unknown');
	assert.equal(legacy.click_count, 5);
	assert.equal(legacy.open_count, 2);
	await sql`insert into settings values(1,${sql.json({ notificationEmail: 'notify@example.org', aiKey: encrypt('fake'), aiBaseUrl: 'https://mock.invalid/v1', companyTone: 'Friendly' })})`;
	let sends = 0,
		reply = false,
		broken = false;
	globalThis.fetch = (async (url, init) => {
		const u = new URL(String(url));
		if (u.hostname === 'oauth2.googleapis.com')
			return Response.json({ access_token: 'access', refresh_token: 'never-plaintext' });
		if (u.pathname.endsWith('/profile'))
			return Response.json({ emailAddress: account, historyId: '7' });
		if (u.pathname.endsWith('/messages/send'))
			return Response.json({ id: 'm' + ++sends, threadId: 'thread' });
		if (u.pathname.endsWith('/history')) {
			if (broken) return new Response('', { status: 403 });
			return Response.json({
				historyId: '9',
				history: [{ messagesAdded: [{ message: { threadId: 'thread', id: 'r' } }] }]
			});
		}
		if (u.pathname.endsWith('/messages')) {
			assert(!u.searchParams.has('q'));
			return Response.json({ messages: [{ id: 'old' }] });
		}
		if (u.pathname.endsWith('/messages/old'))
			return Response.json({
				internalDate: String(Date.now()),
				payload: {
					headers: [
						{ name: 'Subject', value: 'Re: Old' },
						{ name: 'From', value: recipient }
					]
				}
			});
		if (u.pathname.endsWith('/threads/thread')) {
			assert.equal(u.searchParams.get('format'), 'metadata');
			const messages: any[] = [
				{
					id: 'm1',
					threadId: 'thread',
					labelIds: ['SENT'],
					internalDate: String(Date.now() - 600000000)
				}
			];
			if (reply)
				messages.push({
					id: 'r',
					threadId: 'thread',
					internalDate: String(Date.now()),
					payload: {
						headers: [
							{ name: 'From', value: recipient },
							{ name: 'Subject', value: 'Re: Intro' }
						]
					}
				});
			return Response.json({ messages });
		}
		if (u.hostname === 'mock.invalid') {
			assert.match(String(init?.body), /Friendly/);
			assert.match(String(init?.body), /Partnership/);
			return Response.json({
				choices: [
					{ message: { content: JSON.stringify({ subject: 'Ignored', body: 'Any thoughts?' }) } }
				]
			});
		}
		throw new Error('Unexpected request');
	}) as typeof fetch;
	await connect('test', 'verifier');
	assert.notEqual(
		(await sql`select refresh_token from gmail_connection`)[0].refresh_token,
		'never-plaintext'
	);
	const id = crypto.randomUUID();
	function submit(draft: string, root?: string, revision = 0) {
		const request = new Request('https://app.example.org', {
			method: 'POST',
			body: new URLSearchParams({
				submissionId: draft,
				revision: String(revision),
				senderEmail: account,
				recipient,
				subject: root ? 'Re: Intro' : 'Intro',
				body: 'Partnership https://example.org'
			})
		});
		return sendDirect({ request, locals: { user: {} }, params: { id: root } } as never).catch(
			(e) => {
				if (e.status !== 303) throw e;
			}
		);
	}
	await Promise.all([submit(id), submit(id)]);
	assert.equal(sends, 1);
	await sql`update gmail_connection set reconcile_at=now()`;
	const client = await syncGmail();
	assert(client);
	assert((await sql`select candidate_at from direct_emails where id=${old.id}`)[0].candidate_at);
	const notices: string[] = [];
	const notify = async (_: unknown, m: { body: string }) => {
		notices.push(m.body);
		return 'mock';
	};
	await sql`update direct_emails set created_at=now()-interval '30 days',sent_at=now()-interval '119 hours' where id=${id}`;
	await processFollowUps(client, notify);
	assert.equal(notices.length, 0);
	await sql`update direct_emails set sent_at=now()-interval '120 hours' where id=${id}`;
	await processFollowUps(client, notify);
	await processFollowUps(client, notify);
	assert.equal(notices.length, 1);
	assert.match(notices[0], /ready/);
	const [draft] = await sql`select * from direct_emails where follow_up_of=${id}`;
	assert.equal(draft.subject, 'Re: Intro');
	assert.equal(draft.draft_body, 'Any thoughts?');
	assert.equal((await sql`select * from (${conversations}) c`).length, 2);
	assert.equal(sends, 1);
	assert(await createFollowUp(id, 'regenerate', 0));
	assert.equal(await createFollowUp(id, 'regenerate', 0), false);
	await submit(draft.id, id, 0);
	assert.equal(sends, 1);
	await submit(draft.id, id, 1);
	assert.equal(sends, 2);
	assert.equal(
		(await sql`select distinct token from direct_emails where id=${id} or follow_up_of=${id}`)
			.length,
		2
	);
	await Promise.all([createFollowUp(id, 'blank'), createFollowUp(id, 'blank')]);
	const active = await sql`select id from direct_emails where status='draft'`;
	assert.equal(active.length, 1);
	reply = true;
	await syncGmail();
	assert.equal(
		(await sql`select state from (${conversations}) c where id=${id}`)[0].state,
		'Replied'
	);
	await submit(active[0].id, id);
	assert.equal(sends, 2);
	await stopFollowUps(old.id, 'manual');
	await undoReply(old.id);
	assert(await createFollowUp(old.id, 'blank'));
	await stopFollowUps(old.id, 'manual');
	assert.equal(
		(await sql`select status from direct_emails where follow_up_of=${old.id}`)[0].status,
		'paused'
	);
	await undoReply(old.id);
	assert.equal(
		(await sql`select status from direct_emails where follow_up_of=${old.id}`)[0].status,
		'draft'
	);
	await stopFollowUps(old.id, 'dismissed');
	assert.equal(
		(await sql`select state from (${conversations}) c where id=${old.id}`)[0].state,
		'Follow-up dismissed'
	);
	broken = true;
	assert.equal(await syncGmail(), null);
	await sql`insert into direct_emails(id,token,status,recipient,subject,links,sent_at,provider)
		values(gen_random_uuid(),'ses','sent',${recipient},'Manual','{}',now()-interval '6 days','ses')`;
	await sql`insert into direct_emails(id,token,status,recipient,subject,links,sent_at,provider,gmail_account,gmail_thread)
		values(gen_random_uuid(),'failed-sync','sent',${recipient},'Failed sync','{}',now()-interval '6 days','gmail',${account},'unavailable')`;
	await Promise.all([processFollowUps(null, notify), processFollowUps(null, notify)]);
	assert.match(notices[2], /Check your inbox/);
	assert.equal(notices.length, 3);
	assert.match(notices[1], /Check your inbox/);
	assert.equal((await sql`select id from direct_emails where status='draft'`).length, 0);
} finally {
	await sql`drop schema ${sql(schema)} cascade`;
	await sql.end();
}
