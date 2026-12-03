import { migrateMcpOAuth } from '../src/lib/server/mcp-oauth-schema';
import { sql } from '../src/lib/server/db';
await migrateMcpOAuth();
await sql.end();
