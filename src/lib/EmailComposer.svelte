<script lang="ts">
	import type { Snippet } from 'svelte';
	import { emailFontSize, emailMaxWidth } from '#lib/email-layout.js';
	import { appendSignature } from '#lib/email-signature.js';
	import { emailClipboardMarkdown } from '#lib/paste-email.js';
	import { renderEmail } from '#lib/email.js';
	import Icon from '#lib/Icon.svelte';

	let {
		subject = $bindable(''),
		body = $bindable(''),
		recipient = $bindable(''),
		recipientField = false,
		cc = $bindable(''),
		toolbarAction,
		senderEmail = $bindable(''),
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
		cc?: string;
		toolbarAction?: Snippet;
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

	function pasteRichText(event: ClipboardEvent & { currentTarget: HTMLTextAreaElement }) {
		const html = event.clipboardData?.getData('text/html');
		if (!html) return;
		const markdown = emailClipboardMarkdown(html);
		if (!markdown) return;

		event.preventDefault();
		const input = event.currentTarget;
		// Native text insertion keeps this paste in the editor's undo history.
		if (!document.execCommand('insertText', false, markdown)) {
			input.setRangeText(markdown, input.selectionStart, input.selectionEnd, 'end');
			body = input.value;
		}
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

<section class="editor-panel" class:fullscreen={recipientField} aria-label="Email composer">
	<div class="panel-toolbar">
		<div class="tabs">
			{#if recipientField}<a
					href="/direct-emails"
					class="back"
					aria-label="Back to direct emails"
					title="Back to direct emails"
				>
					<Icon name="left" size={18} />
				</a>{/if}
			<button
				type="button"
				aria-pressed={editorTab === 'write'}
				class={{ chosen: editorTab === 'write' }}
				onclick={() => (editorTab = 'write')}
			>
				<Icon name="edit" size={16} /> Compose
			</button>
			<button
				type="button"
				aria-pressed={editorTab === 'preview'}
				class={{ chosen: editorTab === 'preview' }}
				onclick={() => (editorTab = 'preview')}
			>
				<Icon name="eye" size={16} /> Preview
			</button>
		</div>
		{#if toolbarAction}{@render toolbarAction()}{:else}<span class="plain-label">
				Simple by design
			</span>{/if}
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
				<label class="inline-field subject-field">
					<span>From</span>
					<input
						type="email"
						name="senderEmail"
						maxlength="254"
						required
						bind:value={senderEmail}
					/>
				</label>
			</div>
			<label class="inline-field">
				<span>CC</span><input
					type="email"
					multiple
					name="cc"
					placeholder="Add CC recipients"
					bind:value={cc}
				/>
			</label>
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
			name={recipientField ? 'body' : undefined}
			class="body-editor"
			aria-label="Email body"
			placeholder="Start with a hello. Or ask the assistant for a first draft…"
			onpaste={recipientField ? pasteRichText : undefined}
			bind:value={body}
			{@attach attachBodyInput}></textarea>
	{:else}
		{#if recipientField}<input type="hidden" name="body" value={body} />{/if}
		<div class="email-preview" style:font-size={emailFontSize(fontSize)}>
			<div
				class="email-preview-content"
				style:max-width={previewWidth ? `${previewWidth}px` : undefined}
			>
				{@html renderEmail(appendSignature(body, signature), undefined, previewWidth)}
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
	{#if !recipientField}<div class="editor-footer">
			{#if footer}{@render footer()}{:else}<span>
					{body.trim() ? body.trim().split(/\s+/).length : 0} words
				</span>{/if}
		</div>{/if}
</section>

<style>
	.fullscreen {
		flex: 1;
		min-height: 0;
		border: 0;
		border-radius: 0;
		box-shadow: none;
	}
	.fullscreen .panel-toolbar {
		flex-shrink: 0;
	}
	.fullscreen .body-editor,
	.fullscreen .email-preview {
		min-height: 0;
		overflow: auto;
		padding-bottom: 84px;
	}
	.fullscreen .body-editor {
		resize: none;
	}
	.back {
		display: grid;
		place-items: center;
		color: var(--text-secondary);
	}
	@media (max-width: 600px) {
		.fullscreen .address-row {
			grid-template-columns: 1fr;
		}
		.fullscreen .tabs {
			gap: 12px;
		}
	}

	.address-row {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		column-gap: 16px;
	}
	.address-row input {
		min-width: 0;
	}
	.fullscreen .inline-field {
		min-height: 40px;
	}
	.fullscreen .inline-field input {
		font-weight: 400;
		padding-block: 4px;
		min-height: 0;
	}
</style>
