<script lang="ts">
	import AppShell from '#lib/AppShell.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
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
			<p>Send a personal message and follow its opens and link clicks.</p>
		</div>
	</header>
	<div class="direct-content">
		<form method="POST" class="card compose">
			<h2>New email</h2>
			{#if data.config.senderEmail}<p>From {data.config.senderEmail}</p>{/if}
			<input type="hidden" name="submissionId" value={data.submissionId} />
			<label>
				To<input
					name="recipient"
					type="email"
					required
					maxlength="254"
					value={form?.recipient ?? ''}
				/>
			</label>
			<label>
				Subject<input name="subject" required maxlength="250" value={form?.subject ?? ''} />
			</label>
			<label>
				Message<textarea
					name="body"
					rows="8"
					required
					maxlength="50000"
					placeholder="Write your message. Paste a full URL to track clicks."
					value={form?.body ?? ''}></textarea>
			</label>
			{#if form?.message}<p role="alert">{form.message}</p>{/if}
			<button class="primary">Send email</button>
		</form>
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
								</th>
							</tr>
						</thead>
						<tbody>
							{#each data.messages as message (message.id)}<tr>
									<td><strong>{message.subject}</strong><br />{message.recipient}</td><td>
										{message.created_at.toISOString().slice(0, 16).replace('T', ' ')} UTC
									</td><td>
										{message.status === 'sent'
											? 'Sent'
											: message.status === 'sending'
												? 'Awaiting confirmation'
												: 'Send unconfirmed'}
									</td><td>{message.first_opened_at ? 'Open detected' : 'No open detected'}</td><td>
										{message.click_count}
									</td>
								</tr>{/each}
						</tbody>
					</table>
				</div>
			{:else}<p class="empty-history">
					{data.before
						? 'No older emails on this page.'
						: 'Your sent emails and tracking activity will appear here.'}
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
	.compose {
		padding: 24px;
	}
	.compose h2,
	.compose p {
		margin-bottom: 16px;
	}
	.empty-history {
		padding: 0 24px 24px;
	}
	[role='alert'] {
		color: var(--danger-text);
	}
	td {
		overflow-wrap: anywhere;
	}
</style>
