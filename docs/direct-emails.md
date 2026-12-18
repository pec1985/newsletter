# Direct emails and Gmail

Direct emails use the workspace’s shared Gmail account when connected. Otherwise they use the existing SES configuration. Campaigns and notification emails always use SES. Every outgoing message gets its own tracking links and pixel. The app creates and edits drafts in PostgreSQL. Only an explicit send submits a message to the provider.

## Install or upgrade

1. Back up PostgreSQL and the existing `SETTINGS_ENCRYPTION_KEY`. Keep this 64-character hexadecimal key stable across the web server and worker.
2. Install dependencies with `rtk bun install --frozen-lockfile`. For an existing installation, run `rtk bun run db:migrate` before starting the new web server and delivery worker. The direct email changes can also be applied independently with `rtk bun scripts/migrate-direct-emails.ts`. New installations include them in `rtk bun run db:init`.
3. Set `APP_ORIGIN` and `ORIGIN` to the same public HTTPS origin. Build and restart the web server and `rtk bun run worker` with the same database, origin, encryption key and optional Google credentials. No additional worker or webhook is required.
4. Choose **Settings → Sender & signature** to set the sender, signature and optional notification address. Configure SES under **Email delivery** for reminder emails. Leave the address blank to use only the filters and badges in **Direct emails**.
5. Configure **AI engine** and **Writing instructions** to enable suggestions. The original outgoing content, subject, recent outgoing follow-ups and writing preferences go to the configured model. Usage is recorded under Direct email. If generation fails, review the conversation, retry manually or choose **Write manually**.

The migration adds nullable sending timestamps and provider metadata. It preserves every old tracking token, message, draft and click count. Older records only captured the first open. They start at one recorded open if present, with new pixel requests counted individually. Pixel requests can include previews or proxies.

## Optional Google OAuth

1. In [Google Cloud](https://console.cloud.google.com/), select a project and enable the Gmail API.
2. Configure Google Auth Platform branding and audience. Add the connecting user as a test user if applicable. Under Data Access, add only [Gmail send and metadata permissions](https://developers.google.com/workspace/gmail/api/auth/scopes). Google classifies metadata access as restricted. Check verification requirements for your audience before public deployment.
   - `https://www.googleapis.com/auth/gmail.send`
   - `https://www.googleapis.com/auth/gmail.metadata`
3. Create an [OAuth web application client](https://developers.google.com/identity/protocols/oauth2/web-server). Add the exact authorized redirect URI `https://newsletter.example.com/api/gmail/callback`, replacing the example origin with `APP_ORIGIN`. Use the same hostname to sign in.
4. Supply `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` through runtime secrets to both processes. For Kubernetes, use the existing `newsletter-env` Secret. Restart the web server and worker. If both variables are absent, leave Gmail disconnected to use SES.
5. In **Settings → Gmail** choose **Connect Google account** and approve both permissions. All signed-in workspace users can use this shared sender. Choose a mailbox suitable for shared access. The connected address is the From address. Gmail direct emails receive replies there. They do not use the SES Reply-To setting.
6. Confirm the account address and last successful sync. Use **Reconnect** if access expires or is revoked. Disconnect removes the encrypted refresh token and sync state locally. Revoke the grant in your Google account to remove Google-side authorization too. Disconnect before removing credentials. The app avoids switching providers silently when an authorized Gmail request fails.

The server uses a session-bound state value, PKCE and offline access. It encrypts the refresh token using the settings key and keeps short-lived access tokens in memory. It sends MIME messages via Gmail’s send endpoint, which places messages in Sent. Threaded sends use the [Gmail thread ID, matching subject and reply headers](https://developers.google.com/workspace/gmail/api/guides/threads). Keep the original account connected to continue a Gmail thread. To follow up from a different historical SES sender, disconnect Gmail and use the original verified SES identity.

## Review and automation

- The delivery worker checks approximately every five minutes. It uses [Gmail history](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.history/list) and checks known threads on initial connection and cursor expiry. It requests selected headers and metadata only. Incoming message bodies are never retrieved or stored.
- Replies from the original recipient are matched by thread and subject or message references. Common automatic responses and delivery reports are excluded. A message sent separately from Gmail in the thread stops the automatic follow-up. Unusual client headers, aliases and unmarked automatic responses can make detection imperfect. Use **Mark as replied** and **Undo** for manual corrections.
- At 120 hours from successful sending, the worker checks Gmail before automatic drafting and again before saving the suggestion. The app offers one draft per conversation and a reminder with a direct link. For SES, a disconnected account or a failed check, it prompts the user to check the inbox and generate a follow-up manually. A failed AI request also leaves a manual action available.
- **Drafts ready** includes original drafts and follow-ups. Open the subject to review sent messages and independent tracking. Edit, save, regenerate, discard or explicitly send a suggestion. The signature is added on send. Once sent, additional drafts require a manual action. Discarding ends reminders. A reply invalidates pending drafts, including stale browser tabs. Saved cancelled text remains available for review. Undoing a manual reply restores its paused draft.
- Database constraints and a worker lock prevent overlapping active suggestions. Notification claims are committed before SES delivery to avoid duplicate sends after restarts. A crash or uncertain provider response can mean a missed email reminder. The in-app status remains available. Check Sent before retrying any unconfirmed delivery.

## Historical review

Historical sent rows have no reliable send timestamp. They begin with unknown reply status and never qualify for automatic generation or reminders. Use **Settings → Gmail → Check historical replies** for an optional scan. The worker processes 50 messages per pass and persists its page token. If the scan fails, restart it from Settings. The regular reply check runs independently. [Metadata access does not permit Gmail search queries](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list), so large mailboxes may take time. A unique correspondent and normalized subject match after creation still requires a matching stored RFC message reference for automatic confirmation. Without that reference, review the possible reply timestamp in the conversation and choose **Confirm reply** or **Ignore**.

## Verification

Run `rtk bun test` with a test `SETTINGS_ENCRYPTION_KEY`. Set `TEST_DATABASE_URL` to a disposable PostgreSQL database to include the lifecycle test. It creates and removes an isolated schema and mocks Google, AI and email services. Run `rtk bun run build` to generate Paraglide files in a fresh checkout, then `rtk bun run check` and `rtk bun run lint`.
