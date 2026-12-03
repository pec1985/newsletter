<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { onMount } from 'svelte';
	import AppShell from '#lib/AppShell.svelte';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();

	onMount(() => {
		let refreshing = false;
		async function refresh() {
			if (document.hidden || refreshing) return;
			refreshing = true;
			try {
				await invalidate('app:direct-email-history');
			} finally {
				refreshing = false;
			}
		}
		const timer = window.setInterval(refresh, 10000);
		document.addEventListener('visibilitychange', refresh);
		return () => {
			window.clearInterval(timer);
			document.removeEventListener('visibilitychange', refresh);
		};
	});
</script>

<svelte:head><title>Direct emails · Postscript</title></svelte:head>
<AppShell
	companyName={data.config.companyName || 'Your company'}
	section="direct-emails"
	settingsTab=""
	title="Direct emails"
>
	<header class="page-heading">
		<div>
			<h1>Direct emails</h1>
		</div>
		<a class="primary" href="/direct-emails/compose">Compose email</a>
	</header>
	<div class="direct-content">
		<section class="card" id="history">
			<header class="card-heading">
				<h2>Email history</h2>
				<a
					class="secondary"
					data-sveltekit-reload
					href={data.before ? `?before=${data.before}#history` : '/direct-emails#history'}
				>
					Refresh activity
				</a>
			</header>
			{#if data.messages.length}
				<div class="table-wrap">
					<table>
						<thead>
							<tr>
								<th>Subject / recipient</th><th>Created</th><th>Send status</th><th>Opens</th><th>
									Clicks
								</th><th>Content</th>
							</tr>
						</thead>
						<tbody>
							{#each data.messages as message (message.id)}<tr>
									<td>
										<strong>{message.subject || '(No subject)'}</strong><br />{message.recipient}
									</td><td>
										{message.created_at.toISOString().slice(0, 16).replace('T', ' ')} UTC
									</td><td>
										{message.status === 'draft'
											? 'Draft'
											: message.status === 'sent'
												? 'Sent'
												: message.status === 'sending'
													? 'Awaiting confirmation'
													: 'Send unconfirmed'}
									</td><td>
										{message.status === 'draft'
											? '—'
											: message.first_opened_at
												? 'Open detected'
												: 'No open detected'}
									</td><td>
										{message.status === 'draft' ? '—' : message.click_count}
									</td><td>
										<a
											class="secondary"
											href={message.status === 'draft'
												? `/direct-emails/compose?draft=${message.id}`
												: `/direct-emails/${message.id}`}
											aria-label={`${message.status === 'draft' ? 'Edit' : 'View'} ${message.subject || 'email'}`}
										>
											{message.status === 'draft' ? 'Edit draft' : 'View'}
										</a>
									</td>
								</tr>{/each}
						</tbody>
					</table>
				</div>
			{:else}<p class="empty-history">
					{data.before
						? 'No older emails on this page.'
						: 'Your drafts, sent emails, and tracking activity will appear here.'}
				</p>{/if}
			{#if data.before || data.nextCursor}
				<nav class="card-heading" aria-label="Email history pages">
					{#if data.before}<a class="secondary" href="/direct-emails#history">Newest emails</a>{/if}
					{#if data.nextCursor}<a class="secondary" href={`?before=${data.nextCursor}#history`}>
							Older emails
						</a>{/if}
				</nav>
			{/if}
		</section>
	</div>
</AppShell>

<style>
	.direct-content {
		display: grid;
		gap: 24px;
		margin: 0 clamp(16px, 3vw, 35px);
	}
	.empty-history {
		padding: 0 24px 24px;
	}
	td {
		overflow-wrap: anywhere;
	}
</style>
