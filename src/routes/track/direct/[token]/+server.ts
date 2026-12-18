import { sql } from '../../../../lib/server/db';
import { trackingPixel } from '../../../../lib/server/tracking-pixel';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	if (/^[a-f0-9]{64}$/.test(params.token))
		await sql`update direct_emails set open_count=open_count+1,first_opened_at=coalesce(first_opened_at, now()) where token=${params.token}`;
	return trackingPixel();
};
