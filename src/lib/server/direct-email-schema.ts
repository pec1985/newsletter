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
	await sql`alter table direct_emails
		add column if not exists sent_at timestamptz,
		add column if not exists provider_id text,
		add column if not exists provider text,
		add column if not exists gmail_account text,
		add column if not exists gmail_thread text,
		add column if not exists thread_unavailable boolean not null default false,
		add column if not exists message_id text,
		add column if not exists open_count integer not null default 0,
		add column if not exists dismissed_at timestamptz,
		add column if not exists external_sent_at timestamptz,
		add column if not exists candidate_at timestamptz,
		add column if not exists generation_error text,
		add column if not exists revision integer not null default 0,
		add column if not exists replied_at timestamptz,
		add column if not exists reply_source text,
		add column if not exists follow_up_of uuid references direct_emails(id),
		add column if not exists reminded_at timestamptz,
		add column if not exists notification_failed boolean not null default false`;
	await sql`create unique index if not exists direct_follow_up_idx on direct_emails(follow_up_of) where follow_up_of is not null and status in ('draft','sending','unconfirmed') and deleted_at is null`;
	await sql`create index if not exists direct_conversation_idx on direct_emails(follow_up_of,created_at)`;
	await sql`create table if not exists gmail_connection (
		id boolean primary key default true check(id), email text not null,
		refresh_token text not null, history_id text, synced_at timestamptz, problem text,
		reconcile_at timestamptz, page_token text, reconciled_at timestamptz
	)`;
	await sql`alter table gmail_connection add column if not exists scan_failed boolean not null default false`;
	await sql`create index if not exists direct_message_id_idx on direct_emails(gmail_account,message_id) where message_id is not null`;
	await sql`update direct_emails set open_count=1 where first_opened_at is not null and open_count=0`;
	await sql`create index if not exists direct_pending_idx on direct_emails(sent_at) where status='sent' and replied_at is null and deleted_at is null`;
	await sql`create index if not exists direct_emails_history_idx on direct_emails (created_at desc, id desc)`;
}
