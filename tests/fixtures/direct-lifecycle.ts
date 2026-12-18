import assert from 'node:assert/strict';
import { sql } from '../../src/lib/server/db';
import { migrateDirectEmails } from '../../src/lib/server/direct-email-schema';
import { migrateAiUsage } from '../../src/lib/server/ai-usage-schema';
import { encrypt } from '../../src/lib/server/security';
import { createFollowUp, processFollowUps } from '../../src/lib/server/direct-follow-ups';
import { dismissFollowUps, stopFollowUps, undoReply } from '../../src/lib/server/direct-replies';
import { conversations } from '../../src/lib/server/direct-conversations';
import { connect } from '../../src/lib/server/gmail';
import { syncGmail } from '../../src/lib/server/gmail-sync';
import { sendDirect } from '../../src/lib/server/send-direct';
import { deleteDirectDraft } from '../../src/lib/server/direct-email-drafts';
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
	let replyDuringGeneration = false,
		reject = 0,
		failedScan = false,
		failedAuth = false;
	let sends = 0,
		reply = false,
		broken = false;
	globalThis.fetch = (async (url, init) => {
		const u = new URL(String(url));
		if (failedAuth && u.hostname === 'oauth2.googleapis.com')
			return new Response('', { status: 401 });
		if (u.hostname === 'oauth2.googleapis.com')
			return Response.json({ access_token: 'access', refresh_token: 'never-plaintext' });
		if (u.pathname.endsWith('/profile'))
			return Response.json({ emailAddress: account, historyId: '7' });
		if (reject && u.pathname.endsWith('/messages/send'))
			return new Response('', { status: reject });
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
			if (failedScan) return new Response('', { status: 503 });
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
			if (replyDuringGeneration) reply = true;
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
	function submit(draft: string, root?: string, revision = 0, retry = false) {
		const request = new Request('https://app.example.org', {
			method: 'POST',
			body: new URLSearchParams({
				submissionId: draft,
				deliveryChecked: retry ? 'yes' : '',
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
	failedAuth = true;
	await submit(id);
	assert.equal((await sql`select id from direct_emails where id=${id}`).length, 0);
	failedAuth = false;
	await Promise.all([submit(id), submit(id)]);
	assert.equal(sends, 1);
	await sql`update gmail_connection set reconcile_at=now()`;
	failedScan = true;
	assert(await syncGmail());
	assert((await sql`select scan_failed from gmail_connection`)[0].scan_failed);
	failedScan = false;
	await sql`update gmail_connection set scan_failed=false,reconcile_at=now()`;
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
	assert(await createFollowUp(id, { mode: 'regenerate', expected: { id: draft.id, revision: 0 } }));
	assert.equal(
		await createFollowUp(id, { mode: 'regenerate', expected: { id: draft.id, revision: 0 } }),
		false
	);
	await submit(draft.id, id, 0);
	assert.equal(sends, 1);
	reject = 400;
	await submit(draft.id, id, 1);
	assert.equal(
		(await sql`select status from direct_emails where id=${draft.id}`)[0].status,
		'draft'
	);
	reject = 502;
	await submit(draft.id, id, 2);
	assert.equal(
		(await sql`select status from direct_emails where id=${draft.id}`)[0].status,
		'unconfirmed'
	);
	reject = 0;
	await submit(draft.id, id, 2, true);
	assert.equal(sends, 1);
	await submit(draft.id, id, 3, true);
	assert.equal(sends, 2);
	assert.equal(
		(await sql`select distinct token from direct_emails where id=${id} or follow_up_of=${id}`)
			.length,
		2
	);
	await Promise.all([createFollowUp(id, { mode: 'blank' }), createFollowUp(id, { mode: 'blank' })]);
	const active = await sql`select id from direct_emails where status='draft'`;
	assert.equal(active.length, 1);
	assert.equal(await dismissFollowUps(id, null), false);
	assert.equal(await dismissFollowUps(id, { id: draft.id, revision: 0 }), false);
	assert.equal(
		await createFollowUp(id, { mode: 'regenerate', expected: { id: draft.id, revision: 0 } }),
		false
	);
	await sql`update direct_emails set status='sending' where id=${active[0].id}`;
	assert(await syncGmail());
	assert(
		(await sql`select thread_unavailable from direct_emails where id=${id}`)[0].thread_unavailable
	);
	await sql`update direct_emails set status='draft' where id=${active[0].id}`;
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
	assert(await createFollowUp(old.id, { mode: 'blank' }));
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
	const [restored] = await sql`select id,revision from direct_emails where follow_up_of=${old.id}`;
	assert.equal(await dismissFollowUps(old.id, { id: restored.id, revision: 0 }), false);
	assert(await dismissFollowUps(old.id, { id: restored.id, revision: restored.revision }));
	assert.equal(
		(await sql`select state from (${conversations}) c where id=${old.id}`)[0].state,
		'Follow-up dismissed'
	);
	// A new reply during AI generation must win the race against saving and notifying.
	reply = false;
	replyDuringGeneration = true;
	const [late] =
		await sql`insert into direct_emails(id,token,status,recipient,subject,draft_body,links,sent_at,provider,gmail_account,gmail_thread,provider_id)
	values(gen_random_uuid(),'late','sent',${recipient},'Intro','Partnership','{}',now()-interval '6 days','gmail',${account},'thread','m1') returning id`;
	await processFollowUps(client, notify);
	assert.equal(notices.length, 1);
	assert((await sql`select replied_at from direct_emails where id=${late.id}`)[0].replied_at);
	assert.equal((await sql`select id from direct_emails where follow_up_of=${late.id}`).length, 0);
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

	const [saved] = await sql`insert into direct_emails(id,token,status,recipient,subject,links)
		values(gen_random_uuid(),'discard','draft',${recipient},'Discard me','{}') returning id`;
	assert(await deleteDirectDraft(saved.id));
	assert.equal((await sql`select id from (${conversations}) c where id=${saved.id}`).length, 0);
	assert.equal(await deleteDirectDraft(saved.id), false);
	assert.equal(await deleteDirectDraft(old.id), false);
	assert.equal(
		(await sql`select deleted_at from direct_emails where id=${old.id}`)[0].deleted_at,
		null
	);
} finally {
	await sql`drop schema ${sql(schema)} cascade`;
	await sql.end();
}
