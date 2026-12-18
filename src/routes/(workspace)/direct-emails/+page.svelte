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
	function history(filter: string, cursor?: string | null) {
		return (
			'/direct-emails?' +
			new URLSearchParams({ filter, ...(cursor ? { before: cursor } : {}) }) +
			'#history'
		);
	}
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
				<h2>Conversations</h2>
				<a class="secondary" data-sveltekit-reload href={history(data.filter, data.before)}>
					Refresh activity
				</a>
			</header>
			<nav class="filters" aria-label="Conversation filters">
				{#each data.filters as filter (filter.name)}
					<a
						class={filter.name === data.filter ? 'primary' : 'secondary'}
						aria-current={filter.name === data.filter ? 'page' : undefined}
						href={history(filter.name)}
					>
						{filter.name} · {filter.count}
					</a>
				{/each}
			</nav>
			{#if data.messages.length}
				<div class="table-wrap">
					<table>
						<thead>
							<tr>
								<th>Subject / recipient</th><th>Date</th><th>Conversation</th><th>Opens</th><th>
									Clicks
								</th><th>Actions</th>
							</tr>
						</thead>
						<tbody>
							{#each data.messages as message (message.id)}<tr>
									<td>
										<a class="subject" href={`/direct-emails/${message.id}`}>
											<strong>{message.subject || '(No subject)'}</strong>
										</a><br />{message.recipient}
									</td><td>
										<LocalDateTime date={message.sent_at ?? message.created_at} />
									</td><td>
										<span
											class:green={message.state === 'Replied'}
											class:ready={message.state === 'Follow-up draft ready'}
											class="badge"
										>
											{message.state}
										</span>
										{#if message.status !== 'draft'}<br /><small>
												{message.status === 'sent'
													? 'Sent'
													: message.status === 'sending'
														? 'Awaiting confirmation'
														: 'Send unconfirmed'}
											</small>{/if}
										{#if message.candidate_at}<br /><small>Possible reply · Review</small>{/if}
									</td><td>
										{#if message.status === 'draft'}
											—
										{:else if message.first_opened_at}
											<span class="badge green">{message.open_count} detected</span>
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
												action={`/direct-emails/${message.id}?/${message.status === 'draft' ? 'deleteDraft' : 'delete'}`}
												onsubmit={(event) => {
													if (
														!window.confirm(
															message.status === 'draft'
																? `Delete draft “${message.subject || '(No subject)'}”?`
																: `Delete “${message.subject || '(No subject)'}” and all its follow-ups?`
														)
													)
														event.preventDefault();
												}}
											>
												<button
													class="secondary icon-button"
													title={message.status === 'draft' ? 'Delete draft' : 'Delete email'}
													aria-label={`Delete ${message.status === 'draft' ? 'draft ' : ''}${message.subject || 'email'}`}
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
					{#if data.before}<a class="secondary" href={history(data.filter)}>Newest emails</a>{/if}
					{#if data.nextCursor}<a class="secondary" href={history(data.filter, data.nextCursor)}>
							Older emails
						</a>{/if}
				</nav>
			{/if}
		</section>
	</div>
</AppShell>

<style>
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		padding: 0 20px 16px;
	}
	.subject {
		color: inherit;
		text-decoration: none;
	}
	.subject:hover {
		text-decoration: underline;
	}
	.ready {
		background: #e8e4ff;
		color: #47289c;
		border: 1px solid #c9bcff;
	}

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
</style>
