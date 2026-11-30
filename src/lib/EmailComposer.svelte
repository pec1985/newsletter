<script lang="ts">
	import type { Snippet } from 'svelte';
	import { emailFontSize, emailMaxWidth } from '#lib/email-layout.js';
	import { renderEmail } from '#lib/email.js';
	import Icon from '#lib/Icon.svelte';

	let {
		subject = $bindable(''),
		body = $bindable(''),
		recipient = $bindable(''),
		recipientField = false,
		senderEmail = '',
		fontSize = '',
		maxWidth = '',
		signature = '',
		showCampaignFooter = false,
		onUpload,
		audienceTools,
		footer
	}: {
		subject?: string;
		body?: string;
		recipient?: string;
		recipientField?: boolean;
		senderEmail?: string;
		fontSize?: string;
		maxWidth?: string;
		signature?: string;
		showCampaignFooter?: boolean;
		onUpload?: (file: File) => Promise<string>;
		audienceTools?: Snippet;
		footer?: Snippet;
	} = $props();
	let editorTab = $state('write');
	let bodyInput = $state<HTMLTextAreaElement>();
	const previewWidth = $derived(emailMaxWidth(maxWidth));

	function insert(text: string) {
		const position = bodyInput?.selectionStart ?? body.length;
		body = body.slice(0, position) + text + body.slice(position);
	}

	function attachBodyInput(node: HTMLTextAreaElement) {
		bodyInput = node;
		return () => {
			if (bodyInput === node) bodyInput = undefined;
		};
	}

	async function uploadImage(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file || !onUpload) return;
		try {
			const markdown = await onUpload(file);
			if (markdown) insert(markdown);
		} finally {
			input.value = '';
		}
	}
</script>

<section class="editor-panel">
	<div class="panel-toolbar">
		<div class="tabs">
			<button
				type="button"
				class={{ chosen: editorTab === 'write' }}
				onclick={() => (editorTab = 'write')}
			>
				<Icon name="edit" size={16} /> Compose
			</button>
			<button
				type="button"
				class={{ chosen: editorTab === 'preview' }}
				onclick={() => (editorTab = 'preview')}
			>
				<Icon name="eye" size={16} /> Preview
			</button>
		</div>
		<span class="plain-label">Simple by design</span>
	</div>
	<div class="email-fields">
		{#if recipientField}
			<div class="address-row">
				<label class="inline-field subject-field">
					<span>To</span>
					<input
						name="recipient"
						aria-label="Email recipient"
						type="email"
						maxlength="254"
						required
						placeholder="name@example.com"
						bind:value={recipient}
					/>
				</label>
				<div class="inline-field subject-field">
					<span>From</span>
					<strong>{senderEmail || 'Sender not configured'}</strong>
				</div>
			</div>
		{/if}
		<label class="inline-field subject-field">
			<span>Subject</span>
			<input
				name="subject"
				aria-label="Email subject"
				placeholder="A subject worth opening"
				maxlength={recipientField ? 250 : 500}
				bind:value={subject}
			/>
		</label>
	</div>
	{#if editorTab === 'write'}
		<div class="format-toolbar">
			<button type="button" aria-label="Insert bold text" onclick={() => insert('**your text**')}>
				<Icon name="bold" size={16} />
			</button>
			<button type="button" aria-label="Insert italic text" onclick={() => insert('*your text*')}>
				<Icon name="italic" size={16} />
			</button>
			<span class="toolbar-divider"></span>
			<button
				type="button"
				aria-label="Insert a link"
				title="Insert a link"
				onclick={() => insert('[link text](https://example.com)')}
			>
				<Icon name="link" size={17} />
			</button>
			{#if onUpload}
				<label class="upload-button" title="Insert an image">
					<Icon name="image" size={18} /><span class="sr-only">Upload image</span>
					<input
						type="file"
						accept="image/png,image/jpeg,image/webp,image/gif"
						onchange={uploadImage}
					/>
				</label>
			{/if}
			<span class="format-hint">Markdown supported</span>
			{#if audienceTools}{@render audienceTools()}{/if}
		</div>
		<textarea
			class="body-editor"
			aria-label="Email body"
			placeholder="Start with a hello. Or ask the assistant for a first draft…"
			bind:value={body}
			{@attach attachBodyInput}></textarea>
	{:else}
		<div class="email-preview" style:font-size={emailFontSize(fontSize)}>
			<div
				class="email-preview-content"
				style:max-width={previewWidth ? `${previewWidth}px` : undefined}
			>
				{@html renderEmail(body, undefined, previewWidth)}
				{#if signature}<div class="signature">{signature.replaceAll('\\n', '\n')}</div>{/if}
				{#if showCampaignFooter}
					<a
						class="unsubscribe-preview"
						href="#preview"
						onclick={(event) => event.preventDefault()}
					>
						Unsubscribe
					</a>
				{/if}
			</div>
		</div>
	{/if}
	<div class="editor-footer">
		{#if footer}{@render footer()}{:else}<span>
				{body.trim() ? body.trim().split(/\s+/).length : 0} words
			</span>{/if}
	</div>
</section>

<style>
	.address-row {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		column-gap: 16px;
	}
	.address-row input {
		min-width: 0;
	}
	.address-row strong {
		overflow-wrap: anywhere;
	}
</style>
