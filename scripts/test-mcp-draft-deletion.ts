import assert from 'node:assert/strict';
import { sql } from '../src/lib/server/db';
import { digest, token } from '../src/lib/server/security';
import { requireConfig, readScope, writeScope } from '../src/lib/server/mcp-oauth';

// Run against a local test server with the same database and OAuth configuration.
const reader = 'mcp_at_' + token();
const writer = 'mcp_at_' + token();
const campaign = crypto.randomUUID();
const direct = crypto.randomUUID();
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

	await sql`insert into direct_emails(id,token,status,recipient,sender,subject,links,follow_up_of)
	values (${direct},${token()},'sent','','','','{}',null),(${followUp},${token()},'draft','','','','{}',${direct})`;
	const update = (id: string, fields: Record<string, unknown>) =>
		rpc(writer, 'tools/call', { name: updateTool, arguments: { id, ...fields } });
	const read = async (id: string) =>
		(await rpc(reader, 'tools/call', { name: 'get_direct_email', arguments: { id } }))
			.structuredContent;
	for (const id of [direct, followUp]) {
		assert.equal((await remove(directTool, id)).isError, true);
		assert.equal((await update(id, { body: 'Blocked' })).isError, true);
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
	await sql`delete from direct_emails where id in (${direct},${followUp},${draftId})`;
	await sql.end();
}
