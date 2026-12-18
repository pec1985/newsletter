<script lang="ts">
	import { page } from '$app/state';
	import LocalDateTime from '../LocalDateTime.svelte';
	import AppShell from '#lib/AppShell.svelte';
	import DirectComposer from '#lib/DirectComposer.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	const root = $derived(data.root);
</script>

<svelte:head><title>{root.subject} · Direct emails</title></svelte:head>
<AppShell
	companyName={data.config.companyName || 'Your company'}
	section="direct-emails"
	settingsTab=""
	title="Direct emails"
>
	<div class="reader">
		<div class="actions">
			<a class="secondary" href="/direct-emails#history">← Direct emails</a>
			<form
				method="POST"
				action="?/delete"
				onsubmit={(event) => {
					if (!window.confirm('Delete the entire conversation?')) event.preventDefault();
				}}
			>
				<button class="secondary">Delete conversation</button>
			</form>
		</div>
		<header class="actions">
			<div>
				<h1>{root.subject}</h1>
				<p>{root.recipient}</p>
			</div>
			<form class="actions" method="POST" action="?/update">
				<span class="badge" class:green={!!root.replied_at}>{root.state}</span>
				{#if root.replied_at}
					<LocalDateTime date={root.replied_at} />
					{#if root.reply_source === 'manual'}<button class="secondary" name="intent" value="undo">
							Undo
						</button>{/if}
				{:else if root.status === 'sent'}
					<button class="secondary" name="intent" value="reply">Mark as replied</button>
				{/if}
			</form>
		</header>
		{#if root.candidate_at}
			<form class="card actions" method="POST" action="?/update">
				Possible reply · <LocalDateTime date={root.candidate_at} />
				<button class="primary" name="intent" value="confirm">Confirm reply</button>
				<button class="secondary" name="intent" value="ignore">Ignore</button>
			</form>
		{/if}
		{#each data.messages as message, index (message.id)}
			<details
				class="card"
				open={index === data.messages.length - 1 &&
					!['cancelled', 'paused'].includes(message.status)}
			>
				<summary>
					<strong>
						{index === 0
							? 'Original email'
							: ['cancelled', 'paused'].includes(message.status)
								? 'Cancelled follow-up'
								: 'Follow-up'}
					</strong>
					· <LocalDateTime date={message.sent_at ?? message.created_at} />
					<span class="stats">
						{message.status === 'sent'
							? 'Sent'
							: ['cancelled', 'paused'].includes(message.status)
								? 'Saved text only'
								: message.status}
						{#if message.status === 'sent'}
							{message.provider === 'gmail' ? 'via Gmail' : 'via SES'} · {message.open_count} opens ·
							{message.click_count} clicks{/if}
					</span>
				</summary>
				<p>
					{message.sender || 'Unknown sender'} → {message.recipient}{#if message.cc.length}
						· CC {message.cc.join(', ')}{/if}
				</p>
				{#if index}<h3>{message.subject}</h3>{/if}
				{#if message.body_html}
					<iframe
						title={'Email content ' + (index + 1)}
						sandbox=""
						srcdoc={`<!doctype html><meta charset="utf-8"><style>body{margin:0;font:16px/1.5 Arial,sans-serif;color:#202124;overflow-wrap:anywhere}body>:first-child{margin-top:0}img{max-width:100%;height:auto}</style><body>${message.body_html}</body>`}
					></iframe>
				{:else}<pre>{message.draft_body ||
							'The message body was not saved for this email.'}</pre>{/if}
			</details>
		{/each}
		{#if root.external_sent_at}<p>
				Follow-up sent from Gmail · <LocalDateTime date={root.external_sent_at} />
			</p>{/if}
		{#if root.notification_failed}<p role="alert">Reminder delivery could not be confirmed.</p>{/if}
		{#if form?.message && !data.draft}<p role="alert">{form.message}</p>{/if}
		{#if root.status === 'sent' && !root.replied_at}
			{#if !root.monitored}<p>Reply status unknown. Check your inbox before following up.</p>{/if}
			{#if root.generation_error}<p role="alert">{root.generation_error}</p>{/if}
			{#if data.draft}
				<section class="card" id="draft">
					{#if data.draft.status === 'unconfirmed'}
						<p role="alert">Delivery was not confirmed. Check your sent mail before retrying.</p>
					{:else if page.url.searchParams.get('delivery') === 'rejected'}
						<p role="alert">
							Gmail rejected this message. Your draft was saved. Check the addresses and Gmail
							settings before trying again.
						</p>
					{/if}
					<form class="actions" method="POST" action="?/update">
						<h2>Suggested follow-up</h2>
						<input type="hidden" name="submissionId" value={data.draft.id} />
						<input type="hidden" name="revision" value={data.draft.revision} />
						{#if data.draft.status === 'draft'}
							<button class="secondary" name="intent" value="regenerate">Regenerate</button>
							<button class="secondary" name="intent" value="discard">Discard</button>
						{/if}
					</form>
					{#key data.draft.id + ':' + data.draft.revision}
						<DirectComposer
							config={data.config}
							draft={data.draft}
							submissionId={data.draft.id}
							revision={data.draft.revision}
							unconfirmed={data.draft.status === 'unconfirmed'}
							{form}
						/>
					{/key}
				</section>
			{:else if root.state !== 'Check delivery'}
				<form class="actions" method="POST" action="?/update">
					<button class="primary" name="intent" value="manual">Generate follow-up</button>
					<button class="secondary" name="intent" value="blank">Write manually</button>
					{#if root.state !== 'Follow-up dismissed'}<button
							class="secondary"
							name="intent"
							value="dismiss"
						>
							Dismiss follow-ups
						</button>{/if}
				</form>
			{/if}
		{/if}
	</div>
</AppShell>

<style>
	.reader {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 18px;
		width: 100%;
		max-width: 1100px;
		margin-inline: auto;
		padding: clamp(14px, 3vw, 32px);
		overflow-wrap: anywhere;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px;
	}
	.actions > :first-child {
		margin-right: auto;
	}
	h1 {
		font-size: clamp(22px, 3vw, 30px);
		line-height: 1.2;
	}
	.card.actions,
	details,
	#draft .actions {
		padding: clamp(14px, 2vw, 24px);
	}
	summary {
		cursor: pointer;
	}
	.stats,
	p {
		color: var(--text-secondary);
		font-size: 14px;
	}
	.stats {
		display: block;
		margin: 6px 0 0 16px;
	}
	details p {
		margin: 14px 0;
	}
	iframe {
		width: 100%;
		background: white;
		height: clamp(180px, 32vh, 480px);
		border: 0;
	}
	pre {
		white-space: pre-wrap;
	}
	#draft {
		scroll-margin-top: 85px;
		display: flex;
		flex-direction: column;
		min-height: 480px;
	}
	[role='alert'] {
		color: var(--danger-text);
	}
</style>
