import { sql } from './db';

export const conversations = sql`select d.id,d.recipient,d.subject,d.status,d.created_at,d.sent_at,
	d.first_opened_at,d.open_count,d.click_count,d.replied_at,d.candidate_at,d.reply_source,d.generation_error,d.notification_failed,
	case when d.status='draft' then 'Draft'
	when d.status<>'sent' then 'Delivery pending'
	when d.replied_at is not null then 'Replied'
	when children.ready then 'Follow-up draft ready'
	when children.pending then 'Check delivery'
	when d.dismissed_at is not null then 'Follow-up dismissed'
	when children.sent or d.external_sent_at is not null then 'Follow-up sent'
	when d.sent_at<=now()-interval '120 hours' then 'Follow-up due'
	when g.synced_at>=d.sent_at and g.synced_at>now()-interval '15 minutes' and g.problem is null then 'Awaiting reply'
	else 'Reply status unknown' end as state,
	coalesce(g.synced_at>=d.sent_at and g.synced_at>now()-interval '15 minutes' and g.problem is null,false) as monitored,
	d.external_sent_at
	from direct_emails d left join gmail_connection g on g.email=d.gmail_account and not d.thread_unavailable
	left join lateral (select bool_or(status='draft') ready,bool_or(status='sent') sent,
		bool_or(status in ('sending','unconfirmed')) pending from direct_emails where follow_up_of=d.id and deleted_at is null) children on true
	where d.follow_up_of is null and d.deleted_at is null`;

export type Conversation = {
	id: string;
	recipient: string;
	subject: string;
	status: string;
	created_at: Date;
	sent_at: Date | null;
	first_opened_at: Date | null;
	open_count: number;
	click_count: number;
	replied_at: Date | null;
	candidate_at: Date | null;
	reply_source: string | null;
	generation_error: string | null;
	notification_failed: boolean;
	state: string;
	monitored: boolean;
	external_sent_at: Date | null;
};
