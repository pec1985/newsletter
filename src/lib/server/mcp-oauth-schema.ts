import { sql } from './db';

export async function migrateMcpOAuth() {
	await sql`create table if not exists mcp_oauth_grants (
		code_hash text unique, access_hash text unique, challenge text not null,
		client_id text not null, redirect_uri text not null, resource text not null,
		user_id uuid not null references users(id) on delete cascade, expires_at timestamptz not null,
		check ((code_hash is null) <> (access_hash is null))
	)`;
	await sql`alter table mcp_oauth_grants add column if not exists scope text`;
}
