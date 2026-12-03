<script lang="ts">
	import { goto } from '$app/navigation';
	import { readDraftResponse } from '#lib/draft-response.js';
	import AppShell from '#lib/AppShell.svelte';
	import Icon from '#lib/Icon.svelte';
	import { enhance } from '$app/forms';
	import EmailComposer from '#lib/EmailComposer.svelte';
	import WritingAssistant from '#lib/WritingAssistant.svelte';
	import type { KnowledgeSource } from '#lib/knowledge.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let recipient = $derived(form?.recipient ?? data.draft?.recipient ?? '');
	let senderEmail = $derived(
		form?.senderEmail ?? (data.draft?.senderEmail || data.config.senderEmail) ?? ''
	);
	let cc = $derived(form?.cc ?? data.draft?.cc ?? '');
	let submitting = $state<'save' | 'send' | null>(null);
	let subject = $derived(form?.subject ?? data.draft?.subject ?? '');
	let body = $derived(form?.body ?? data.draft?.body ?? '');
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
			subject = result.subject;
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

<svelte:head><title>Compose email · Postscript</title></svelte:head>
<AppShell
	companyName={data.config.companyName || 'Your company'}
	section="direct-emails"
	settingsTab=""
	title="Compose email"
	fillContent
>
	<form
		use:enhance={({ action }) => {
			submitting = action.search === '?/save' ? 'save' : 'send';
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
		<input type="hidden" name="submissionId" value={form?.submissionId || data.submissionId} />
		<EmailComposer
			bind:cc
			bind:recipient
			recipientField
			bind:subject
			bind:body
			bind:senderEmail
			signature={data.config.signature}
			fontSize={data.config.emailFontSize}
			maxWidth={data.config.emailMaxWidth}
			onUpload={upload}
		>
			{#snippet toolbarAction()}
				<div class="compose-actions">
					<button type="submit" class="primary" disabled={pending || !!submitting}>
						<Icon name="send" size={16} />{submitting === 'send'
							? 'Sending…'
							: form?.unconfirmed
								? 'Retry send'
								: 'Send'}
					</button>
					<button
						type="submit"
						class="secondary"
						formaction="?/save"
						formnovalidate
						disabled={pending || !!submitting || form?.unconfirmed}
					>
						{submitting === 'save' ? 'Saving…' : 'Save draft'}
					</button>
				</div>
			{/snippet}
		</EmailComposer>
		{#if form?.message}<p role="alert">{form.message}</p>{/if}
		{#if form?.unconfirmed}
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
		aiConfigured={!!data.config.aiKey}
		onSend={chat}
		onSettings={() => void goto('/settings/ai')}
	/>
</AppShell>

<style>
	.compose-actions {
		display: flex;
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
