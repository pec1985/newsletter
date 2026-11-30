import { migrateDirectEmails } from '../src/lib/server/direct-email-schema';
import { sql } from '../src/lib/server/db';

await migrateDirectEmails();
await sql.end();
