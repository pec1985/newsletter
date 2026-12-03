<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { onMount } from 'svelte';
	import LocalDateTime from './LocalDateTime.svelte';
	import Icon from '#lib/Icon.svelte';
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
								</th><th>Actions</th>
							</tr>
						</thead>
						<tbody>
							{#each data.messages as message (message.id)}<tr>
									<td>
										<strong>{message.subject || '(No subject)'}</strong><br />{message.recipient}
									</td><td>
										<LocalDateTime date={message.created_at} />
									</td><td>
										{#if message.status === 'draft'}
											<span class="badge neutral">Draft</span>
										{:else if message.status === 'sent'}
											<span class="badge green">Sent</span>
										{:else if message.status === 'sending'}
											<span class="badge">Awaiting confirmation</span>
										{:else}
											<span class="badge unconfirmed">Send unconfirmed</span>
										{/if}
									</td><td>
										{#if message.status === 'draft'}
											—
										{:else if message.first_opened_at}
											<span class="badge green">Open detected</span>
										{:else}
											<span class="badge neutral">No open detected</span>
										{/if}
									</td><td>
										{message.status === 'draft' ? '—' : message.click_count}
									</td><td>
										<div class="row-actions">
											<a
												class="secondary icon-button"
												href={`/direct-emails/${message.id}`}
												title={message.status === 'draft' ? 'Edit draft' : 'View email'}
												aria-label={`${message.status === 'draft' ? 'Edit' : 'View'} ${message.subject || 'email'}`}
											>
												<Icon name={message.status === 'draft' ? 'edit' : 'eye'} size={18} />
											</a>
											<form
												method="POST"
												action={`/direct-emails/${message.id}?/delete`}
												onsubmit={(event) => {
													if (
														!window.confirm(
															`Delete “${message.subject || '(No subject)'}” from email history?`
														)
													)
														event.preventDefault();
												}}
											>
												<button
													class="secondary icon-button"
													title="Delete email"
													aria-label={`Delete ${message.subject || 'email'}`}
												>
													<Icon name="trash" size={18} />
												</button>
											</form>
										</div>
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
	.row-actions {
		display: flex;
		align-items: center;
		gap: 0.35rem;
	}
	.badge.neutral {
		background: var(--surface-muted);
		color: var(--text-secondary);
		border-color: var(--border);
	}
	.badge.unconfirmed {
		background: var(--danger-bg);
		color: var(--danger-text);
		border-color: var(--danger-border);
	}
</style>
