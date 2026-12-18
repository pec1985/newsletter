<script lang="ts">
	import AppShell from '#lib/AppShell.svelte';
	import DirectComposer from '#lib/DirectComposer.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Compose email · Postscript</title></svelte:head>
<AppShell
	companyName={data.config.companyName || 'Your company'}
	section="direct-emails"
	settingsTab=""
	title="Compose email"
	fillContent
>
	<DirectComposer
		config={data.config}
		account={data.account}
		draft={data.draft}
		submissionId={data.submissionId}
		{form}
	/>
</AppShell>
