import assert from 'node:assert/strict';
import postgres from 'postgres';
import { sql } from '../src/lib/server/db';
import { digest, token } from '../src/lib/server/security';
import { requireConfig, readScope, writeScope } from '../src/lib/server/mcp-oauth';

// Run against a local test server with the same database and OAuth configuration.
const reader = 'mcp_at_' + token();
const writer = 'mcp_at_' + token();
const campaign = crypto.randomUUID();
const direct = crypto.randomUUID();
const previous = crypto.randomUUID();
const followUp = crypto.randomUUID();
let draftId: string | null = null;
try {
	const config = await requireConfig();
	assert.equal(new URL(config.resource).hostname, '127.0.0.1');
	const [user] = await sql`select id from users limit 1`;
	for (const [key, scope] of [
		[reader, readScope],
		[writer, writeScope]
	]) {
		await sql`insert into mcp_oauth_grants(access_hash,challenge,client_id,redirect_uri,resource,user_id,expires_at,scope)
			values (${digest(key)},'test',${config.client},${config.callback},${config.resource},${user.id},now()+interval '5 minutes',${scope})`;
	}
	async function rpc(key: string, method: string, params = {}) {
		const response = await fetch(config!.resource, {
			method: 'POST',
			headers: {
				authorization: 'Bearer ' + key,
				accept: 'application/json, text/event-stream',
				'content-type': 'application/json'
			},
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
		});
		assert.equal(response.status, 200);
		const body = await response.json();
		assert.ok(body.result, JSON.stringify(body.error));
		return body.result;
	}
	const newsletterTool = 'delete_newsletter_draft';
	const directTool = 'delete_direct_email_draft';
	const updateTool = 'update_direct_email_draft';
	for (const key of [reader, writer]) {
		const { tools } = await rpc(key, 'tools/list');
		for (const name of [newsletterTool, directTool, updateTool]) {
			const tool = tools.find((item: { name: string }) => item.name === name);
			assert.equal(Boolean(tool), key === writer);
			if (tool) assert.equal(tool.annotations.destructiveHint, true);
		}
	}
	const remove = (name: string, id: string) =>
		rpc(writer, 'tools/call', { name, arguments: { id } });
	assert.equal((await remove(newsletterTool, 'invalid')).isError, true);
	await sql`insert into campaigns(id,title,status) values (${campaign},'Test','scheduled')`;
	assert.equal((await remove(newsletterTool, campaign)).isError, true);
	await sql`update campaigns set status='draft' where id=${campaign}`;
	await sql`insert into deliveries(campaign_id,email,name,locale,subject,body,token) values (${campaign},'test@example.com','Test','en','Test','Test',${token()})`;
	assert.equal((await remove(newsletterTool, campaign)).isError, true);
	await sql`delete from deliveries where campaign_id=${campaign}`;
	assert.deepEqual((await remove(newsletterTool, campaign)).structuredContent, {
		id: campaign,
		status: 'deleted'
	});
	assert.equal((await remove(newsletterTool, campaign)).isError, true);

	await sql`insert into direct_emails(id,token,status,recipient,sender,cc,subject,draft_body,links,follow_up_of)
		values
		(${direct},${token()},'sent','alice@example.com','Alex <alex@example.com>','{}','Meeting','Original','{}',null),
		(${previous},${token()},'sent','alice@example.com','alex@example.com','{}','Re: Meeting','Previous','{}',${direct}),
		(${followUp},${token()},'draft','alice@example.com','alex@example.com','{bob@example.com}','Re: Meeting','Draft','{}',${direct})`;
	// Gmail can restore a rejected send to draft status with its attempted preview.
	await sql`update direct_emails set body_html='<p>Draft</p>' where id=${followUp}`;
	const update = (id: string, fields: Record<string, unknown>) =>
		rpc(writer, 'tools/call', { name: updateTool, arguments: { id, ...fields } });
	const read = async (id: string) =>
		(await rpc(reader, 'tools/call', { name: 'get_direct_email', arguments: { id } }))
			.structuredContent;
	for (const id of [direct, previous, followUp])
		assert.equal((await remove(directTool, id)).isError, true);
	for (const id of [direct, previous])
		assert.equal((await update(id, { body: 'Blocked' })).isError, true);

	const original = await read(direct);
	const sibling = await read(previous);
	const draft = await read(followUp);
	assert.equal(draft.revision, 0);
	assert.equal(draft.body_html, '<p>Draft</p>');
	assert.equal(draft.follow_up_of, direct);
	assert.equal(draft.conversation_id, direct);
	assert.equal(
		(
			await rpc(reader, 'tools/call', {
				name: updateTool,
				arguments: { id: followUp, body: 'Read-only' }
			})
		).isError,
		true
	);
	const saved = await update(followUp, { revision: 0, body: '**New follow-up**' });
	assert.equal(saved.structuredContent?.id, followUp, saved.content[0].text);
	assert.equal(saved.structuredContent.revision, 1);
	const edited = await read(followUp);
	assert.deepEqual(edited, { ...draft, body: '**New follow-up**', body_html: null, revision: 1 });
	assert.equal((await update(followUp, { revision: 0, body: 'Stale' })).isError, true);
	for (const field of ['to', 'recipient', 'senderEmail']) {
		const result = await update(followUp, { [field]: 'other@example.com', body: 'Blocked' });
		assert.equal(result.isError, true);
		assert.match(result.content[0].text, /original sender and recipient/);
	}
	assert.deepEqual(await read(followUp), edited);
	assert.deepEqual(await read(direct), original);
	assert.deepEqual(await read(previous), sibling);
	const changes = { subject: 'Re: Friday', cc: [] };
	assert.equal(
		(
			await update(followUp, {
				...changes,
				senderEmail: 'alex@example.com',
				to: 'alice@example.com'
			})
		).structuredContent.revision,
		2
	);
	assert.deepEqual(await read(followUp), {
		...edited,
		...changes,
		revision: 2,
		follow_ups: edited.follow_ups.map((item: { id: string }) =>
			item.id === followUp ? { ...item, ...changes } : item
		)
	});

	const concurrent = await Promise.all(
		['First', 'Second'].map((body) => update(followUp, { revision: 2, body }))
	);
	assert.equal(concurrent.filter((result) => result.isError).length, 1);
	assert.equal((await read(followUp)).revision, 3);

	// Historical messages may lack a sender even after the editor has selected one.
	for (const sender of [null, '']) {
		await sql`update direct_emails set sender=${sender} where id=${direct}`;
		const before = await read(followUp);
		for (const senderEmail of ['other@example.com', '']) {
			const result = await update(followUp, { senderEmail, body: 'Blocked' });
			assert.equal(result.isError, true);
			assert.match(result.content[0].text, /sender/);
		}
		assert.deepEqual(await read(followUp), before);
		const result = await update(followUp, {
			body: 'Historical follow-up',
			revision: before.revision
		});
		assert.equal(result.structuredContent.revision, before.revision + 1);
		assert.equal((await read(followUp)).sender, 'alex@example.com');
	}

	// Set this to a second local test database with the direct email schema.
	const otherUrl = process.env.MCP_TEST_OTHER_DATABASE_URL;
	if (otherUrl) {
		assert.equal(new URL(otherUrl).hostname, '127.0.0.1');
		assert.notEqual(otherUrl, process.env.DATABASE_URL);
		const other = postgres(otherUrl);
		const foreignId = crypto.randomUUID();
		try {
			await other`insert into direct_emails(id,token,status,recipient,subject,draft_body,links)
				values (${foreignId},${token()},'draft','alice@example.com','Other workspace','Private','{}')`;
			assert.equal((await update(foreignId, { revision: 0, body: 'Blocked' })).isError, true);
			assert.deepEqual(
				(await other`select draft_body,revision from direct_emails where id=${foreignId}`)[0],
				{ draft_body: 'Private', revision: 0 }
			);
		} finally {
			await other`delete from direct_emails where id=${foreignId}`;
			await other.end();
		}
	}
	assert.equal((await update(crypto.randomUUID(), { body: 'Missing' })).isError, true);
	const created = await rpc(writer, 'tools/call', {
		name: 'create_direct_email_draft',
		arguments: { recipient: 'alice@example.com', body: 'Original' }
	});
	const id: string = created.structuredContent.id;
	draftId = id;
	assert.equal((await read(id)).recipient, 'alice@example.com');
	assert.equal((await update(id, {})).isError, true);
	assert.equal((await update(id, { status: 'sent' })).isError, true);
	assert.equal((await update(id, { body: 'x'.repeat(50001) })).isError, true);
	const fields = {
		to: 'alice@example.com',
		cc: ['bob@example.com'],
		senderEmail: 'sender@example.com',
		subject: 'Meeting',
		body: 'Original'
	};
	assert.equal((await update(id, fields)).structuredContent.id, id);
	const before = await read(id);
	assert.equal(before.body, fields.body);
	assert.equal(before.recipient, fields.to);
	assert.equal(before.sender, fields.senderEmail);
	assert.deepEqual(before.cc, fields.cc);
	assert.equal(before.subject, fields.subject);
	const edits = await Promise.all(
		['**Friday**', '**Monday**'].map((body) => update(id, { body, revision: before.revision }))
	);
	assert.equal(edits.filter((edit) => edit.isError).length, 1);
	const after = await read(id);
	assert.ok(['**Friday**', '**Monday**'].includes(after.body));
	assert.deepEqual(after, { ...before, body: after.body, revision: before.revision + 1 });
	await update(id, { cc: [], subject: '' });
	const cleared = await read(id);
	assert.deepEqual(cleared.cc, []);
	assert.equal(cleared.subject, '');
	assert.deepEqual((await remove(directTool, id)).structuredContent, {
		id,
		status: 'deleted'
	});
	assert.equal((await remove(directTool, id)).isError, true);
	assert.equal((await update(id, { body: 'Deleted' })).isError, true);
	assert.ok((await sql`select deleted_at from direct_emails where id=${id}`)[0].deleted_at);
	console.log('MCP draft editing and deletion checks passed.');
} finally {
	await sql`delete from mcp_oauth_grants where access_hash in (${digest(reader)},${digest(writer)})`;
	await sql`delete from deliveries where campaign_id=${campaign}`;
	await sql`delete from campaigns where id=${campaign}`;
	await sql`delete from direct_emails where id in (${direct},${previous},${followUp},${draftId})`;
	await sql.end();
}
