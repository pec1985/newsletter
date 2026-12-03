<script lang="ts">
	import { onMount } from 'svelte';

	let { date }: { date: Date } = $props();
	let mounted = $state(false);
	onMount(() => {
		mounted = true;
	});
</script>

<time datetime={date.toISOString()}>{mounted ? date.toLocaleString() : date.toISOString()}</time>
