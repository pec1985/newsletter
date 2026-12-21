import assert from 'node:assert/strict';
import postgres from 'postgres';
import { digest, token } from '../src/lib/server/security';
import { readScope, writeScope } from '../src/lib/server/mcp-oauth';

// After bun run build, supply two local, migrated test databases without existing drafts with a user each.
function installation(database: string, port: number) {
	const url = new URL(database);
	assert.equal(url.hostname, '127.0.0.1');
	const db = postgres(database);
	url.searchParams.set('default_transaction_read_only', 'on');
	const origin = 'http://127.0.0.1:' + port;
	const callback = origin + '/callback';
	const resource = origin + '/mcp';
	const reader = 'mcp_at_' + token();
	const writer = 'mcp_at_' + token();
	const server = Bun.spawn(['node', 'build'], {
		env: {
			...process.env,
			HOST: '127.0.0.1',
			PORT: String(port),
			DATABASE_URL: url.href,
			APP_ORIGIN: origin,
			MCP_OAUTH_REDIRECT_URI: callback,
			MCP_OAUTH_CLIENT_ID: 'test-list'
		},
		stdout: 'inherit'
	});
	const ids = Array.from({ length: 5 }, () => crypto.randomUUID())
		.sort()
		.reverse();
	async function setup() {
		const [user] = await db`select id from users limit 1`;
		for (const [key, scope] of [
			[reader, readScope],
			[writer, writeScope]
		]) {
			await db`insert into mcp_oauth_grants(access_hash,challenge,client_id,redirect_uri,resource,user_id,expires_at,scope)
				values (${digest(key)},'test','test-list',${callback},${resource},${user.id},now()+interval '5 minutes',${scope})`;
		}
		for (let i = 0; i < ids.length; i++) {
			await db`insert into direct_emails(id,token,status,recipient,subject,draft_body,links,created_at,deleted_at)
				values (${ids[i]},${token()},${i === 3 ? 'sent' : 'draft'},${i === 2 ? 'x' + recipient : recipient},'Test','secret','{}',
				${i === 2 ? '2026-01-01T00:00:00.123457Z' : '2026-01-01T00:00:00.123456Z'},${i === 4 ? new Date() : null})`;
		}
		for (let i = 0; i < 100 && server.exitCode === null; i++) {
			if (await fetch(resource).catch(() => null)) return;
			await Bun.sleep(50);
		}
		throw Error('Test server failed to start');
	}
	async function rpc(key: string, method: string, params = {}, status = 200) {
		const response = await fetch(resource, {
			method: 'POST',
			headers: {
				authorization: 'Bearer ' + key,
				accept: 'application/json, text/event-stream',
				'content-type': 'application/json'
			},
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
		});
		assert.equal(response.status, status);
		if (status === 200) return (await response.json()).result;
	}
	async function list(args: object) {
		const result = await rpc(reader, 'tools/call', { name, arguments: args });
		assert.ok(!result.isError, JSON.stringify(result.content));
		assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
		return result.structuredContent;
	}
	async function close() {
		server.kill('SIGKILL');
		await server.exited;
		await db`delete from direct_emails where id in ${db(ids)}`;
		await db`delete from mcp_oauth_grants where access_hash in (${digest(reader)},${digest(writer)})`;
		await db.end();
	}
	return { setup, rpc, list, close, reader, writer, ids };
}

const recipient = token().slice(0, 12) + '@example.com';
const name = 'list_direct_email_drafts';
assert.ok(
	process.env.TEST_DATABASE_A && process.env.TEST_DATABASE_B,
	'Set TEST_DATABASE_A and TEST_DATABASE_B'
);
assert.notEqual(process.env.TEST_DATABASE_A, process.env.TEST_DATABASE_B);
const a = installation(process.env.TEST_DATABASE_A, 58141);
const b = installation(process.env.TEST_DATABASE_B, 58142);
try {
	await a.setup();
	await b.setup();
	const findTool = async (key: string) =>
		(await a.rpc(key, 'tools/list')).tools.find((t: { name: string }) => t.name === name);
	assert.equal((await findTool(a.reader)).annotations.readOnlyHint, true);
	assert.equal(await findTool(a.writer), undefined);
	await a.rpc(b.reader, 'tools/call', { name, arguments: { limit: 1 } }, 401);
	for (const args of [{ accountId: 'b' }, { limit: 51 }, { limit: 0 }, { cursor: 'bad' }]) {
		assert.equal((await a.rpc(a.reader, 'tools/call', { name, arguments: args })).isError, true);
	}
	assert.deepEqual(await a.list({ recipient: 'missing-' + recipient }), {
		drafts: [],
		nextCursor: null
	});
	for (const instance of [a, b]) {
		const { ids, list } = instance;
		const probe = await list({ limit: 1 });
		assert.equal(probe.drafts.length, 1);
		assert.equal(probe.drafts[0].id, ids[2]);
		assert.equal((await list({ cursor: probe.nextCursor, limit: 1 })).drafts[0].id, ids[0]);
		const filter = { recipient: recipient.toUpperCase(), limit: 1 };
		const first = await list(filter);
		const draft = {
			id: ids[0],
			recipient,
			subject: 'Test',
			status: 'draft',
			createdAt: '2026-01-01T00:00:00.123456Z'
		};
		assert.deepEqual(first.drafts, [draft]);
		assert.ok(first.nextCursor);
		assert.deepEqual(await list({ ...filter, cursor: first.nextCursor }), {
			drafts: [{ ...draft, id: ids[1] }],
			nextCursor: null
		});
	}
	console.log('MCP draft listing passed on two read-only connections.');
} finally {
	await Promise.all([a.close(), b.close()]);
}
