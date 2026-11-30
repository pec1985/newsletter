<script lang="ts">
	import AppShell from '#lib/AppShell.svelte';
	import { Editor } from '@tiptap/core';
	import StarterKit from '@tiptap/starter-kit';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	let editor = $state.raw<Editor>();
	let body = $state('');
	let pending = $state('');
	let linkError = $state('');
	function mountEditor(element: HTMLDivElement) {
		const instance = new Editor({
			element,
			content: form?.body || '',
			extensions: [
				StarterKit.configure({
					heading: false,
					strike: false,
					underline: false,
					blockquote: false,
					code: false,
					codeBlock: false,
					horizontalRule: false,
					link: { openOnClick: false, defaultProtocol: 'https' }
				})
			],
			editorProps: {
				attributes: { role: 'textbox', 'aria-label': 'Message', 'aria-multiline': 'true' }
			},
			onUpdate: ({ editor }) => {
				body = editor.getHTML();
			}
		});
		body = instance.getHTML();
		editor = instance;
		return () => instance.destroy();
	}
	function editLink() {
		if (!editor) return;
		const value = window.prompt(
			'Link URL (leave empty to remove)',
			editor.getAttributes('link').href || ''
		);
		if (value === null) return;
		linkError = '';
		const chain = editor.chain().focus().extendMarkRange('link');
		if (!value.trim()) {
			chain.unsetLink().run();
			return;
		}
		const url = URL.parse(value.trim());
		if (!url || !['http:', 'https:'].includes(url.protocol)) {
			linkError = 'Enter a full HTTP or HTTPS URL.';
			return;
		}
		if (editor.state.selection.empty && !editor.isActive('link')) {
			chain
				.insertContent({
					type: 'text',
					text: url.href,
					marks: [{ type: 'link', attrs: { href: url.href } }]
				})
				.run();
		} else chain.setLink({ href: url.href }).run();
	}
</script>

<svelte:head><title>Compose email · Postscript</title></svelte:head>
<AppShell
	companyName={data.config.companyName || 'Your company'}
	section="direct-emails"
	settingsTab=""
	title="Compose email"
>
	<header class="page-heading">
		<h1>Compose email</h1>
		<a class="secondary" href="/direct-emails">Email history</a>
	</header>
	<form
		method="POST"
		action="?/send"
		onsubmit={(event) => {
			pending = (event.submitter as HTMLButtonElement)?.formAction.endsWith('?/draft')
				? 'draft'
				: 'send';
		}}
	>
		<input type="hidden" name="submissionId" value={data.submissionId} />
		<input type="hidden" name="body" value={body} />
		<section class="card compose">
			{#if data.config.senderEmail}<p>From {data.config.senderEmail}</p>{/if}
			<label>
				To<input
					type="email"
					name="recipient"
					maxlength="254"
					required
					value={form?.recipient ?? ''}
				/>
			</label>
			<label>
				Subject<input name="subject" maxlength="250" required value={form?.subject ?? ''} />
			</label>
			<div class="message-label">Message</div>
			<div class="toolbar" role="group" aria-label="Text formatting">
				<button type="button" onclick={() => editor?.chain().focus().toggleBold().run()}>
					<strong>Bold</strong>
				</button>
				<button type="button" onclick={() => editor?.chain().focus().toggleItalic().run()}>
					<em>Italic</em>
				</button>
				<button type="button" onclick={() => editor?.chain().focus().toggleBulletList().run()}>
					Bullet list
				</button>
				<button type="button" onclick={() => editor?.chain().focus().toggleOrderedList().run()}>
					Numbered list
				</button>
				<button type="button" onclick={editLink}>Link</button>
			</div>
			<div class="editor" {@attach mountEditor}></div>
			{#if linkError}<p role="alert">{linkError}</p>{/if}
			{#if form?.message}<p role="status">{form.message}</p>{/if}
			<button class="primary" disabled={!editor || !!pending}>
				{pending === 'send' ? 'Sending…' : 'Send email'}
			</button>
		</section>
		<aside class="card assistant">
			<h2>AI assistant</h2>
			<label>
				Drafting instructions<textarea
					name="prompt"
					maxlength="4000"
					rows="5"
					placeholder="Introduce our newsletter to a potential advertiser in Spanish."
					value={form?.prompt ?? ''}></textarea>
			</label>
			<p>Uses your company context, writing instructions, and current draft.</p>
			<button class="secondary" formaction="?/draft" formnovalidate disabled={!editor || !!pending}>
				{pending === 'draft' ? 'Drafting…' : 'Draft with AI'}
			</button>
		</aside>
	</form>
</AppShell>

<style>
	form {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(240px, 1fr);
		gap: 20px;
		margin: 0 clamp(16px, 3vw, 35px);
		align-items: start;
	}
	.compose,
	.assistant {
		padding: 24px;
	}
	p,
	h2 {
		margin-bottom: 16px;
	}
	.message-label {
		font-size: 14px;
		font-weight: 500;
		margin-bottom: 9px;
	}
	.toolbar {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		padding: 6px;
		background: var(--surface-muted);
		border: 1px solid var(--border);
		border-radius: 7px 7px 0 0;
	}
	.toolbar button {
		padding: 5px 8px;
		border-radius: 4px;
	}
	.toolbar button:hover,
	.toolbar button:focus-visible {
		background: var(--accent-tint);
	}
	.editor {
		border: 1px solid var(--border);
		border-top: 0;
		border-radius: 0 0 7px 7px;
		margin-bottom: 20px;
	}
	.editor :global(.tiptap) {
		min-height: 240px;
		padding: 12px;
		overflow-wrap: anywhere;
	}
	.editor :global(.tiptap p) {
		margin: 0 0 0.5em;
		color: inherit;
	}
	.editor :global(ul),
	.editor :global(ol) {
		padding-left: 1.6em;
	}
	.editor :global(ul) {
		list-style: disc;
	}
	.editor :global(ol) {
		list-style: decimal;
	}
	.editor :global(a) {
		color: var(--accent);
		text-decoration: underline;
	}
	@media (max-width: 900px) {
		form {
			grid-template-columns: 1fr;
		}
	}
</style>
