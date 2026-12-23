<script lang="ts">
	let { data, form } = $props();
</script>

<svelte:head><title>Власник · 8bitagency</title></svelte:head>

<main>
	{#if data.owner}
		<form method="POST" action="?/leave" class="panel">
			<b>Режим власника увімкнено.</b>
			<a class="btn primary" href="/">До гри</a>
			<button class="btn">Вийти</button>
		</form>
	{:else if data.ready}
		<form method="POST" action="?/enter" class="panel">
			<input type="password" name="key" placeholder="Ключ" autocomplete="current-password" aria-label="Ключ" required />
			<button class="btn primary">Увійти</button>
			{#if form?.error}<p>{form.error}</p>{/if}
			<a class="btn ghost" href="/">До гри</a>
		</form>
	{:else}
		<div class="panel">
			Ключ власника не налаштовано.
			<a class="btn primary" href="/">До гри</a>
		</div>
	{/if}
</main>

<style>
	main {
		min-height: 100dvh;
		display: grid;
		place-items: center;
		padding: 16px;
	}
	.panel {
		width: min(320px, 100%);
		padding: 20px;
		display: grid;
		gap: 10px;
	}
	input {
		width: 100%;
		background: var(--surface-2);
		border: 1px solid var(--line);
		border-radius: var(--r-sm);
		padding: 10px 12px;
	}
	a {
		text-align: center;
		text-decoration: none;
	}
	p {
		color: var(--bad);
		font-size: 14px;
	}
</style>
