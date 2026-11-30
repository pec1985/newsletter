import { sql } from '#lib/server/db.js';
import { trackingPixel } from '#lib/server/tracking-pixel.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	if (/^[a-f0-9]{64}$/.test(params.token))
		await sql`update direct_emails set first_opened_at=coalesce(first_opened_at, now()) where token=${params.token} and first_opened_at is null`;
	return trackingPixel();
};
