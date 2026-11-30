<script lang="ts">
	import { goto } from '$app/navigation';
	import AppShell from '#lib/AppShell.svelte';
	import EmailComposer from '#lib/EmailComposer.svelte';
	import WritingAssistant from '#lib/WritingAssistant.svelte';
	import type { KnowledgeSource } from '#lib/knowledge.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let recipient = $state('');
	let subject = $state('');
	let body = $state('');
	let pending = $state(false);
	let uploadError = $state('');
	let messages = $state<{ role: string; content: string; sources?: KnowledgeSource[] }[]>([
		{
			role: 'assistant',
			content:
				'What would you like this email to say? Tell me who it is for, what you want to share, and which language to use.'
		}
	]);
	$effect(() => {
		if (!form) return;
		recipient = form.recipient || '';
		subject = form.subject || '';
		body = form.body || '';
	});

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
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					subject,
					body,
					messages: conversation
						.slice(1)
						.slice(-39)
						.map(({ role, content }) => ({ role, content }))
				})
			});
			const result = await response.json();
			if (!response.ok) throw new Error(result.message || 'Could not draft this email.');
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
>
	<form method="POST" action="?/send" class="direct-compose-form">
		<input type="hidden" name="submissionId" value={data.submissionId} />
		<input type="hidden" name="body" value={body} />
		<EmailComposer
			bind:recipient
			recipientField
			bind:subject
			bind:body
			senderEmail={data.config.senderEmail}
			fontSize={data.config.emailFontSize}
			maxWidth={data.config.emailMaxWidth}
			onUpload={upload}
		/>
		{#if uploadError}<p role="alert">{uploadError}</p>{/if}
		{#if form?.message}<p role="alert">{form.message}</p>{/if}
		<div class="send-actions">
			<button class="primary" disabled={pending}>
				{pending ? 'Sending…' : 'Send email'}
			</button>
		</div>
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
	.direct-compose-form {
		display: grid;
		gap: 16px;
		margin: 24px clamp(16px, 3vw, 35px);
	}
	.send-actions {
		display: flex;
		justify-content: flex-end;
	}
	[role='alert'] {
		color: var(--danger-text);
	}
</style>
