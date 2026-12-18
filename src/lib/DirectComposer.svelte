<script lang="ts">
	import { goto } from '$app/navigation';
	import { readDraftResponse } from '#lib/draft-response.js';

	import Icon from '#lib/Icon.svelte';
	import { enhance } from '$app/forms';
	import EmailComposer from '#lib/EmailComposer.svelte';
	import WritingAssistant from '#lib/WritingAssistant.svelte';
	import type { KnowledgeSource } from '#lib/knowledge.js';
	type Draft = {
		recipient: string;
		senderEmail: string;
		cc: string;
		subject: string;
		body: string;
	};
	let {
		config,
		draft,
		submissionId,
		account,
		form,
		revision,
		unconfirmed = false
	}: {
		config: Record<string, string>;
		draft: Draft | null;
		submissionId: string;
		account?: string;
		revision?: number;
		unconfirmed?: boolean;
		form?:
			(Partial<Draft> & { message?: string; submissionId?: string; unconfirmed?: boolean }) | null;
	} = $props();
	let recipient = $derived(form?.recipient ?? draft?.recipient ?? '');
	let senderEmail = $derived(
		form?.senderEmail ?? (account || draft?.senderEmail || config.senderEmail) ?? ''
	);
	let cc = $derived(form?.cc ?? draft?.cc ?? '');
	let submitting = $state<'save' | 'send' | 'delete' | null>(null);
	let subject = $derived(form?.subject ?? draft?.subject ?? '');
	let body = $derived(form?.body ?? draft?.body ?? '');
	let pending = $state(false);
	let uploadError = $state('');
	let messages = $state<{ role: string; content: string; sources?: KnowledgeSource[] }[]>([
		{
			role: 'assistant',
			content:
				'What would you like this email to say? Tell me who it is for, what you want to share, and which language to use.'
		}
	]);

	async function upload(file: File) {
		const formData = new FormData();
		formData.set('file', file);
		const response = await fetch('/api/media', { method: 'POST', body: formData });
		const result = await response.json();
		if (!response.ok) {
			uploadError = result.message || 'Could not upload this image.';
			return '';
		}
		uploadError = '';
		return `\n\n![${file.name.replace(/[\[\]]/g, '')}](${result.url})\n\n`;
	}

	async function chat(prompt: string) {
		const conversation = [...messages, { role: 'user', content: prompt }];
		messages = conversation;
		pending = true;
		try {
			const response = await fetch('/api/direct-email-draft', {
				method: 'POST',
				headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
				body: JSON.stringify({
					subject,
					body,
					messages: conversation
						.slice(1)
						.slice(-39)
						.map(({ role, content }) => ({ role, content }))
				})
			});
			const result = await readDraftResponse(response);
			if (revision === undefined) subject = result.subject;
			body = result.body;
			messages = [
				...conversation,
				{ role: 'assistant', content: result.message, sources: result.sources }
			];
		} catch (error) {
			messages = [
				...conversation,
				{
					role: 'assistant',
					content: error instanceof Error ? error.message : 'Could not draft this email.'
				}
			];
		} finally {
			pending = false;
		}
	}
</script>

<form
	use:enhance={({ action }) => {
		submitting =
			action.search === '?/deleteDraft' ? 'delete' : action.search === '?/save' ? 'save' : 'send';
		return async ({ update }) => {
			try {
				await update();
			} finally {
				submitting = null;
			}
		};
	}}
	method="POST"
	action="?/send"
	class="direct-compose-form"
>
	<input type="hidden" name="submissionId" value={form?.submissionId || submissionId} />
	{#if revision !== undefined}<input type="hidden" name="revision" value={revision} />{/if}
	<EmailComposer
		bind:cc
		bind:recipient
		recipientField
		bind:subject
		bind:body
		bind:senderEmail
		signature={config.signature}
		fontSize={config.emailFontSize}
		maxWidth={config.emailMaxWidth}
		onUpload={upload}
	>
		{#snippet toolbarAction()}
			<div class="compose-actions">
				<button type="submit" class="primary" disabled={pending || !!submitting}>
					<Icon name="send" size={16} />{submitting === 'send'
						? 'Sending…'
						: unconfirmed || form?.unconfirmed
							? 'Retry send'
							: revision !== undefined
								? 'Send follow-up'
								: 'Send'}
				</button>
				<button
					type="submit"
					class="secondary"
					formaction="?/save"
					formnovalidate
					disabled={pending || !!submitting || unconfirmed || form?.unconfirmed}
				>
					{submitting === 'save' ? 'Saving…' : 'Save draft'}
				</button>
				{#if draft && revision === undefined && !unconfirmed && !form?.unconfirmed}
					<button
						type="submit"
						class="secondary"
						formaction={`/direct-emails/${submissionId}?/deleteDraft`}
						formnovalidate
						disabled={pending || !!submitting}
						onclick={(event) => {
							if (!window.confirm('Delete this draft and any unsaved changes?'))
								event.preventDefault();
						}}
					>
						<Icon name="trash" size={16} />{submitting === 'delete' ? 'Deleting…' : 'Delete draft'}
					</button>
				{/if}
			</div>
		{/snippet}
	</EmailComposer>
	{#if form?.message}<p role="alert">{form.message}</p>{/if}
	{#if unconfirmed || form?.unconfirmed}
		{#key form}
			<label class="delivery-check">
				<input type="checkbox" name="deliveryChecked" value="yes" required />
				I checked delivery and confirmed this email was not delivered.
			</label>
		{/key}
	{/if}
	{#if uploadError}<p role="alert">{uploadError}</p>{/if}
</form>
<WritingAssistant
	{messages}
	busy={pending}
	aiConfigured={!!config.aiKey}
	onSend={chat}
	onSettings={() => void goto('/settings/ai')}
/>

<style>
	.direct-compose-form {
		container-type: inline-size;
	}
	@container (max-width: 610px) {
		.direct-compose-form :global(.panel-toolbar) {
			height: auto;
			flex-direction: column;
			align-items: stretch;
			padding: 0 12px 12px;
			gap: 8px;
		}
		.direct-compose-form :global(.tabs) {
			height: 44px;
		}
		.compose-actions button {
			flex: 1;
			padding-inline: 8px;
			white-space: nowrap;
		}
	}

	.compose-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
	}
	.direct-compose-form {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 22rem;
	}
	.delivery-check {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 24px 16px;
	}
	.delivery-check input {
		width: auto;
	}
	[role='alert'] {
		padding: 10px 24px;
		color: var(--danger-text);
	}
</style>
