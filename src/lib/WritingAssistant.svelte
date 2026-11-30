<script lang="ts">
	import { tick } from 'svelte';
	import Icon from '#lib/Icon.svelte';
	import type { KnowledgeSource } from '#lib/knowledge.js';

	type AssistantMessage = {
		role: string;
		content: string;
		sources?: KnowledgeSource[];
	};
	let {
		messages,
		busy = false,
		aiConfigured = true,
		onSend,
		onSettings
	}: {
		messages: AssistantMessage[];
		busy?: boolean;
		aiConfigured?: boolean;
		onSend: (message: string) => void | Promise<void>;
		onSettings: () => void;
	} = $props();

	let open = $state(false);
	let message = $state('');
	let conversation = $state<HTMLDivElement>();
	let input = $state<HTMLTextAreaElement>();
	let launcher = $state<HTMLButtonElement>();

	$effect(() => {
		const count = messages.length;
		const waiting = busy;
		const node = conversation;
		if (open && node && (count || waiting)) {
			const nearBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 140;
			if (nearBottom)
				void tick().then(() => {
					node.scrollTop = node.scrollHeight;
				});
		}
	});

	async function openAssistant() {
		open = true;
		await tick();
		input?.focus({ preventScroll: true });
		if (conversation) conversation.scrollTop = conversation.scrollHeight;
	}

	function closeAssistant() {
		open = false;
		launcher?.focus({ preventScroll: true });
	}

	async function send() {
		const content = message.trim();
		if (!content || busy) return;
		message = '';
		await onSend(content);
	}

	function useSuggestion(value: string) {
		message = value;
		input?.focus();
	}

	function attachConversation(node: HTMLDivElement) {
		conversation = node;
		return () => {
			if (conversation === node) conversation = undefined;
		};
	}

	function attachInput(node: HTMLTextAreaElement) {
		input = node;
		return () => {
			if (input === node) input = undefined;
		};
	}

	function attachLauncher(node: HTMLButtonElement) {
		launcher = node;
		return () => {
			if (launcher === node) launcher = undefined;
		};
	}
</script>

{#if open}
	<div
		class="assistant-panel floating-assistant"
		id="drafting-assistant"
		role="dialog"
		aria-label="AI writing assistant"
		tabindex="-1"
		onkeydown={(event) => {
			if (event.key === 'Escape') {
				event.stopPropagation();
				closeAssistant();
			}
		}}
	>
		<div class="assistant-title">
			<span class="ai-icon"><Icon name="spark" size={20} /></span>
			<div>
				<h2>Writing assistant</h2>
				<p>Draft, refine, and find the right words.</p>
			</div>
			<button
				class="assistant-close"
				aria-label="Close writing assistant"
				title="Close writing assistant"
				onclick={closeAssistant}
			>
				<Icon name="close" size={20} />
			</button>
		</div>
		<div class="conversation" {@attach attachConversation}>
			<span class="conversation-date">LET’S MAKE SOMETHING GOOD</span>
			{#each messages as item, index (index + '-' + item.role)}
				<div class={['chat-message', { 'user-message': item.role === 'user' }]}>
					{#if item.role === 'assistant'}
						<span class="chat-avatar"><Icon name="spark" size={14} /></span>
					{/if}
					<div>
						{item.content}
						{#if item.sources?.length}
							<details class="chat-sources">
								<summary>Sources consulted · {item.sources.length}</summary>
								{#each item.sources as source (source.id)}
									<details>
										<summary>{source.title} · {source.heading}</summary>
										<small>{source.filename} · Revision {source.revision}</small>
										<pre>{source.content}</pre>
									</details>
								{/each}
							</details>
						{/if}
					</div>
				</div>
			{/each}
			{#if busy}<div class="thinking">Finding the words…</div>{/if}
			{#if !aiConfigured}
				<div class="assistant-setup">
					<Icon name="key" size={16} />
					<p>
						Bring your own AI key.<br />
						<button onclick={onSettings}>Configure your AI engine</button> to start the conversation.
					</p>
				</div>
			{/if}
		</div>
		<div class="suggestions">
			<button onclick={() => useSuggestion('Make this more personal and conversational.')}>
				Make it more personal
			</button>
			<button onclick={() => useSuggestion('Suggest a shorter, more compelling subject line.')}>
				Improve the subject
			</button>
		</div>
		<form
			class="chat-input"
			onsubmit={(event) => {
				event.preventDefault();
				void send();
			}}
		>
			<textarea
				aria-label="Message the writing assistant"
				{@attach attachInput}
				bind:value={message}
				placeholder="What would you like to share?"
				rows="3"></textarea>
			<div>
				<span>Your ideas. Your voice.</span>
				<button
					class="primary icon-button"
					aria-label="Send message"
					disabled={busy || !message.trim()}
				>
					<Icon name="arrow" size={18} />
				</button>
			</div>
		</form>
		<p class="assistant-footnote">You’re always the editor. Review before sending.</p>
	</div>
{/if}
<button
	class="assistant-launcher"
	{@attach attachLauncher}
	onclick={() => (open ? closeAssistant() : void openAssistant())}
	aria-label={open ? 'Close writing assistant' : 'Open writing assistant'}
	aria-expanded={open}
	aria-controls="drafting-assistant"
	aria-haspopup="dialog"
>
	<Icon name={open ? 'close' : 'spark'} size={22} /><span>
		{busy ? 'Writing…' : 'AI assistant'}
	</span>
</button>
