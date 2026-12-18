<script lang="ts">
	import { page } from '$app/state';
	import type { PageData } from '../routes/(workspace)/settings/[tab]/$types';
	import LocalDateTime from '../routes/(workspace)/direct-emails/LocalDateTime.svelte';
	let { account, configured }: { account?: PageData['gmail']; configured?: boolean } = $props();
</script>

<form method="POST" action="?/google" data-sveltekit-reload>
	<h3>Gmail for direct emails</h3>
	<p>
		Connect one shared account to send direct emails and check reply headers. Campaigns still use
		Amazon SES.
	</p>
	{#if page.url.searchParams.get('google') === 'denied'}
		<p role="alert">Authorization was cancelled or expired. Please connect again.</p>
	{:else if page.url.searchParams.get('google') === 'failed'}
		<p role="alert">
			Could not connect. Check the Google client credentials, callback URL, encryption key and both
			Gmail permissions.
		</p>
	{/if}
	{#if account}
		<strong>{account.problem ? 'Needs attention' : 'Connected'} · {account.email}</strong>
		{#if account.problem}<p role="alert">{account.problem}</p>{/if}
		<p>
			Last successful sync · {#if account.synced_at}<LocalDateTime
					date={account.synced_at}
				/>{:else}Pending{/if}
		</p>
	{:else}<p>Disconnected · Direct emails use SES.</p>{/if}
	{#if !configured}<p>Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable Gmail.</p>{/if}
	<div>
		<button class="primary" name="intent" value="connect" disabled={!configured}>
			{account ? 'Reconnect' : 'Connect Google account'}
		</button>
		{#if account}<button class="secondary" name="intent" value="disconnect">Disconnect</button>{/if}
	</div>
	{#if account}
		<p>
			Optionally scan Gmail headers once for replies to historical emails. Review possible matches
			in Direct emails.
		</p>
		{#if account.scan_failed}<p role="alert">
				Historical scan failed. Check your connection and start the scan again.
			</p>{/if}
		<button class="secondary" name="intent" value="reconcile" disabled={!!account.reconcile_at}>
			{account.reconciled_at
				? 'Scan complete'
				: account.reconcile_at
					? 'Scan in progress'
					: 'Check historical replies'}
		</button>
	{/if}
</form>

<style>
	form {
		display: grid;
		gap: 12px;
		padding-bottom: 24px;
		margin-bottom: 24px;
		border-bottom: 1px solid var(--border);
	}
	div {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	[role='alert'] {
		color: var(--danger-text);
	}
</style>
