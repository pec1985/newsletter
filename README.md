# Postscript

A self-hostable, AI-assisted newsletter workspace. Draft campaigns in Markdown, translate them per locale with your own LLM, send through AWS SES, and track opens and unsubscribes — all from a single workspace you run yourself.

## Features

- **Markdown campaign editor** with `{{name}}` personalization and sanitized HTML / plain-text previews.
- **Per-locale translation** using any OpenAI-compatible model, with per-language review and approval before anything is sent.
- **Immutable, signed language versions** — send immediately or schedule for a future time in your own timezone.
- **[Direct emails](docs/direct-emails.md)** with optional Gmail OAuth, reply tracking and five-day follow-up drafts.
- **AWS SES delivery** through a background worker, with open tracking and RFC 8058 one-click unsubscribe headers.
- **Contacts management** with a bulk JSON API (up to 20,000 contacts per import), consent handling, and revocable bearer keys.
- **Retrieval-augmented drafting** from an uploaded knowledge base, embedded with pgvector.
- **Per-campaign AI spend accounting** and pluggable image hosting (local Postgres or ImageKit).

Built with SvelteKit, TypeScript, Tailwind, Bun, and Postgres.

## Quick start

```bash
bun install
docker compose up -d --build --wait
cp .env.example .env              # then set SETTINGS_ENCRYPTION_KEY (openssl rand -hex 32)
bun run db:setup
bun run dev -- --host 127.0.0.1   # in a second terminal, run: bun run worker
```

Open <http://127.0.0.1:5173> and sign in with **admin / admin** (local testing only). See [Getting started](docs/getting-started.md) for the full walkthrough.

## Documentation

- [Getting started](docs/getting-started.md) — local setup, running the app, and verification.
- [Campaign workflow](docs/workflow.md) — drafting, translating, reviewing, sending, and navigation.
- [Scheduled sending](docs/scheduling.md) — deadlines and future-dated delivery.
- [Integrations](docs/integrations.md) — AI engine, AWS SES, image hosting, and connection validation.
- [Knowledge base](docs/knowledge-base.md) — company context and retrieval-augmented drafting.
- [AI spending](docs/ai-spending.md) — token accounting and cost estimates.
- [Contacts API](docs/contacts-api.md) — the bulk contacts API and API key management.
- [Status and limitations](docs/limitations.md) — MVP boundaries and email deliverability notes.
- [Container deployment](deploy/README.md) — Docker builds and GHCR publishing.

## License

Copyright (C) 2026 Pedro Enrique.

This program is free software: you can redistribute it and/or modify it under the terms of the **GNU Affero General Public License v3.0** as published by the Free Software Foundation. See [LICENSE](LICENSE) for the full text.

If you run a modified version of this software as a network service, the AGPL requires you to offer its users the corresponding source code of your modified version.

## Newsletter MCP server

Run `bun run db:migrate` when upgrading an existing database. Use an existing Contacts API key or create one in **Settings → API keys**. In your MCP client, choose Streamable HTTP, enter `https://<your-app-host>/mcp`, and set the `Authorization` header to `Bearer <YOUR_API_KEY>`.

- `create_newsletter_draft` takes a campaign `title` and optional `subject` and Markdown `body`.
- `create_direct_email_draft` accepts one `to` address, a `cc` list, `subject`, Markdown `body`, and an optional `senderEmail`. All fields can be filled in later. Existing clients can also use `recipient` for `to` and a comma-separated string for `cc`.
- `update_direct_email_draft` requires `drafts:write` and edits a standalone or follow-up draft in place. Pass the draft’s own UUID as `id` and at least one of `to` (or `recipient`), `cc`, `senderEmail`, `subject` or Markdown `body`. Omitted fields keep their values. Use an empty string or an empty CC list to clear a field. The tool returns the same ID, editor URL and new revision. For a follow-up, you can edit the body, subject and CC list. Keep the original recipient and sender. The tool rejects missing, deleted and sent emails.
- `delete_newsletter_draft` permanently deletes a draft and its prepared versions. Campaigns with delivery records are protected.
- `delete_direct_email_draft` soft-deletes a direct email draft. Follow-ups are protected. Both deletion tools take a draft UUID as `id`, require `drafts:write`, and reject non-drafts.
- `search_newsletters` and `search_direct_emails` search subjects and bodies. Newsletter search also matches titles. Direct email search also matches sender, recipient and CC. Both accept optional `query` and `status` filters.
- `get_newsletter` and `get_direct_email` take an `id` from a search or list result. Newsletters include the original Markdown and source language. Direct emails include the stored Markdown and HTML preview when available. Older sent emails may have only HTML or no saved body.
- `list_direct_email_drafts` requires `emails:read` and lists drafts in the authenticated workspace, newest first. Use `{"limit": 1}` to check connectivity or filter by `recipient` for an exact, case-insensitive match on the primary address before retrying creation. Each entry in `drafts` contains only `id`, `recipient`, `subject`, `status` and `createdAt`. Pass `nextCursor` as `cursor` with the same filter until it is null. The default `limit` is 20 (1–50). No matches return `{"drafts": [], "nextCursor": null}`. Invalid credentials return HTTP 401.
- `list_upcoming_newsletters` returns drafts and scheduled campaigns in planned send order, with undated drafts last. `list_upcoming_direct_emails` returns unsent drafts, newest first. Direct emails have no scheduled send time.
- `get_newsletter_analytics` takes a campaign `id` and returns delivery totals and a breakdown by language. Metrics include total deliveries, sent, pending, failed, suppressed, unique opens, and attributed unsubscribes. The open rate is the percentage of sent deliveries with a tracked open and is null when there are no sends.
- `list_newsletter_analytics` returns the same totals and open rate for each campaign, newest created first. Set `mode` to `ses` for production sends or `local` for simulations. An optional `status` filter selects a campaign status such as `sent` or `attention`. Both analytics tools use the existing `emails:read` permission.

All other search and list tools accept `limit` (1–100, default 25) and `offset`. Pass the returned `nextOffset` as `offset` to continue until it is null.

Example arguments for `create_direct_email_draft`

```json
{
	"to": "alex@example.com",
	"cc": ["sam@example.com", "lee@example.com"],
	"subject": "Thursday meeting",
	"body": "Hi Alex, can we meet on Thursday?"
}
```

Both draft creation tools return the draft ID and an editor URL. Sign in to review the draft. Direct emails can be saved with incomplete addresses and sent from the composer when ready.

To replace only the message, read the draft with `get_direct_email` and pass its `id` and `revision` to `update_direct_email_draft`. The revision is optional. Including it prevents overwriting a newer save.

```json
{
	"id": "a3a17d27-2135-4f8c-b110-2f4afdeb175b",
	"revision": 0,
	"body": "Hi Alex, can we meet on Friday instead?"
}
```

### Connect an MCP client with OAuth

The app acts as the authorization server for its own workspace. Set `APP_ORIGIN` to the public HTTPS origin. In Settings → API keys → MCP OAuth, paste the exact redirect URI provided by your MCP client and save. Changes apply immediately. A blank field falls back to the optional deployment setting `MCP_OAUTH_REDIRECT_URI`. With neither value set, MCP OAuth is disabled. HTTP is supported for loopback development. The client ID defaults to `newsletter-mcp`. Set `MCP_OAUTH_CLIENT_SECRET` on both sides if your client requires a secret.

Run `bun run db:migrate` for an existing installation and restart the app with those settings. In the client, select OAuth for the Streamable HTTP endpoint `https://YOUR_APP_HOST/mcp` and enter the registered client ID. The client discovers the endpoints automatically. Sign in with your newsletter account and approve the requested permissions. The S256 PKCE authorization code is single-use and expires after five minutes. Newly approved access tokens have no expiry. The default permissions are `emails:read` and `drafts:write`. A client can request either scope separately.

After upgrading, reconnect once to approve persistent access and email reads. Earlier grants retain their original scope and expiry. To revoke OAuth access for a client, a database administrator can delete its rows from `mcp_oauth_grants` by `client_id`. API keys can still be revoked individually in Settings.
