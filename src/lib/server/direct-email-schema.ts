import { sql } from './db';

export async function migrateDirectEmails() {
	await sql`create table if not exists direct_emails (
		id uuid primary key, token text not null unique, recipient text not null,
		subject text not null, links text[] not null,
		status text not null default 'sending', created_at timestamptz not null default now(),
		first_opened_at timestamptz, click_count integer not null default 0
	)`;
	await sql`alter table direct_emails add column if not exists draft_body text`;
	await sql`alter table direct_emails add column if not exists body_html text`;
	await sql`alter table direct_emails add column if not exists sender text`;
	await sql`alter table direct_emails add column if not exists cc text[] not null default '{}'`;
	await sql`alter table direct_emails add column if not exists deleted_at timestamptz`;
	await sql`alter table direct_emails add column if not exists retry_id uuid`;
	await sql`create index if not exists direct_emails_history_idx on direct_emails (created_at desc, id desc)`;
}
