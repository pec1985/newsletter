<script lang="ts">
	import AppShell from '#lib/AppShell.svelte';
	import GmailSettings from '#lib/GmailSettings.svelte';
	import { settingsLinks } from '#lib/navigation.js';
	import Icon from '#lib/Icon.svelte';
	import Workspace from '#lib/Workspace.svelte';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

{#if data.settingsTab === 'gmail'}
	<AppShell
		companyName={data.config.companyName || 'Your company'}
		section="settings"
		settingsTab="gmail"
		title="Gmail"
	>
		<div class="settings-layout">
			<nav class="settings-nav" aria-label="Settings navigation">
				{#each settingsLinks as tab (tab.id)}
					<a
						class:active={tab.id === 'gmail'}
						href={`/settings/${tab.id}`}
						aria-current={tab.id === 'gmail' ? 'page' : undefined}
					>
						<Icon name={tab.icon} size={18} />{tab.label}
					</a>
				{/each}
				<form method="POST" action="/logout" class="settings-logout">
					<button type="submit"><Icon name="logout" size={18} /> Sign out</button>
				</form>
			</nav>
			<section class="card settings-card">
				<GmailSettings account={data.gmail} configured={data.googleConfigured} />
				<p>
					Five-day reminders use the <a href="/settings/sender">notification email</a>. Leave it
					blank for in-app updates only.
				</p>
			</section>
		</div>
	</AppShell>
{:else}
	{#key data.settingsTab}<Workspace
			{data}
			section="settings"
			settingsTab={data.settingsTab}
		/>{/key}
{/if}
