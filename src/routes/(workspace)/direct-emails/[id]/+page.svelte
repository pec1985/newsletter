<script lang="ts">
	import AppShell from '#lib/AppShell.svelte';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<svelte:head><title>{data.message.subject} · Direct emails</title></svelte:head>
<AppShell
	companyName={data.config.companyName || 'Your company'}
	section="direct-emails"
	settingsTab=""
	title="Direct emails"
>
	<div class="reader">
		<div class="reader-actions">
			<a class="secondary" href="/direct-emails#history">Email history</a>
			<form
				method="POST"
				action="?/delete"
				onsubmit={(event) => {
					if (!window.confirm('Delete this email from history?')) event.preventDefault();
				}}
			>
				<button class="secondary">Delete email</button>
			</form>
		</div>
		<article class="card message" aria-labelledby="message-subject">
			<header>
				<h1 id="message-subject">{data.message.subject}</h1>
				<dl>
					{#if data.message.sender}
						<dt>From</dt>
						<dd>{data.message.sender}</dd>
					{/if}
					<dt>To</dt>
					<dd>{data.message.recipient}</dd>
					{#if data.message.cc.length}<dt>CC</dt>
						<dd>{data.message.cc.join(', ')}</dd>{/if}
					<dt>Date</dt>
					<dd>
						<time datetime={data.message.created_at.toISOString()}>
							{new Intl.DateTimeFormat('en', {
								dateStyle: 'medium',
								timeStyle: 'short',
								timeZone: 'UTC'
							}).format(data.message.created_at)} UTC
						</time>
					</dd>
				</dl>
			</header>
			{#if data.message.body_html !== null}
				<iframe
					title="Email content"
					sandbox=""
					srcdoc={`<!doctype html><meta charset="utf-8"><style>body{margin:0;font:16px/1.5 Arial,sans-serif;color:#202124;overflow-wrap:anywhere}body>:first-child{margin-top:0}img{max-width:100%;height:auto}</style><body>${data.message.body_html}</body>`}
				></iframe>
			{:else}
				<p>The message body was not saved for this email.</p>
			{/if}
		</article>
	</div>
</AppShell>

<style>
	.reader-actions {
		display: flex;
		justify-content: space-between;
	}
	.reader {
		padding: clamp(16px, 3vw, 32px);
	}
	.message {
		margin-top: 16px;
		padding: clamp(16px, 3vw, 32px);
		overflow-wrap: anywhere;
	}
	header {
		border-bottom: 1px solid var(--border, #ddd);
		padding-bottom: 16px;
		margin-bottom: 20px;
	}
	h1 {
		font-family: inherit;
		font-size: clamp(21px, 3vw, 28px);
		font-weight: 600;
		line-height: 1.25;
	}
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 4px 12px;
		margin: 16px 0 0;
		font-size: 14px;
	}
	dt {
		color: var(--text-secondary);
	}
	dd {
		margin: 0;
	}
	iframe {
		display: block;
		width: 100%;
		height: 60vh;
		border: 0;
		background: white;
	}
</style>
