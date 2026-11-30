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
	<header class="page-heading">
		<div>
			<h1>{data.message.subject}</h1>
			<p>To {data.message.recipient}</p>
		</div>
		<a class="secondary" href="/direct-emails#history">Email history</a>
	</header>
	<section class="card message-body" aria-label="Message content">
		{#if data.message.body_html !== null}
			<iframe title="Email content" sandbox="" srcdoc={data.message.body_html}></iframe>
		{:else}
			<p>The message body was not saved for this email.</p>
		{/if}
	</section>
</AppShell>

<style>
	.message-body {
		margin: 0 clamp(16px, 3vw, 35px);
		padding: 16px;
	}
	iframe {
		width: 100%;
		height: 60vh;
		border: 0;
		background: white;
	}
</style>
