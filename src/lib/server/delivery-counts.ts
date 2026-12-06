import { sql } from './db';

export const deliveryCounts = sql`count(d.id)::int as total,
	count(*) filter(where d.status in ('sent','delivered'))::int as sent,
	count(*) filter(where d.status in ('queued','processing'))::int as pending,
	count(*) filter(where d.status='failed')::int as failed,
	count(*) filter(where d.status='suppressed')::int as suppressed,
	count(*) filter(where d.first_opened_at is not null)::int as opened,
	count(d.unsubscribed_at)::int as unsubscribed`;
