<script lang="ts">
	import type { Live } from '$lib/live.svelte';
	import { CUSTOM_FEE, ROLE_NAME, TIER_NAME, tierOf } from '$lib/types';
	import Avatar from './Avatar.svelte';
	import Icon from './Icon.svelte';
	import Modal from './Modal.svelte';
	import Num from './Num.svelte';

	let { live }: { live: Live } = $props();
	let custom = $state(false);
	const empty = () => ({ business: '', goals: '', wishes: '', competitors: '', usp: '' });
	let form = $state(empty());
	const FIELDS: { key: keyof ReturnType<typeof empty>; label: string; hint: string }[] = [
		{ key: 'business', label: 'Що за бізнес', hint: 'Кавʼярня на Подолі, своя обсмажка' },
		{ key: 'goals', label: 'Цілі', hint: 'Більше гостей зранку, впізнаваність у районі' },
		{ key: 'wishes', label: 'Побажання', hint: 'Затишно, без пафосу, щоб студенти теж заходили' },
		{ key: 'competitors', label: 'Конкуренти', hint: 'Aroma, One Love, кавові кіоски біля метро' },
		{ key: 'usp', label: 'УТП', hint: 'Що у вас є, чого нема в інших' }
	];
	const g = $derived(live.game!);
	const sick = $derived((g.sick ?? []).map((r) => ROLE_NAME[r]));
	/** Денний ліміт брифів на гравця; null — без ліміту (демо, власник). */
	const spent = $derived(live.access.briefsLeft === 0);
	const locked = $derived(!!g.activeRun || g.bankrupt || sick.length > 0 || spent);
</script>

<section class="wrap" data-tour="inbox">
	<div class="head sticky">
		<h2>Вхідні брифи</h2>
		<button class="btn human sm" data-tour="custom" disabled={locked} onclick={() => (custom = true)}><Icon name="plus" size={14} />Свій бриф</button>
	</div>
	{#if locked && g.activeRun}
		<p class="muted">Команда зайнята брифом. Нові підождуть.</p>
	{:else if sick.length}
		<p class="muted">{sick.join(' і ')} на лікарняному. Дай команді вихідний.</p>
	{:else if spent}
		<p class="muted">Сьогоднішні брифи скінчились. Наступний завтра.</p>
	{/if}
	{#if live.error && !custom}<p class="err">{live.error}</p>{/if}
	{#each g.inbox as b (b.id)}
		<article class="brief panel rise">
			<header>
				<Avatar who="client" client={b.client} size={40} />
				<div class="who">
					<div class="client">{b.client.name}{#if b.client.role}<span class="role">, {b.client.role}</span>{/if}</div>
					<div class="faint biz">{b.client.business}</div>
				</div>
				<div class="fee"><Num value={b.fee} width={6} suffix=" ₴" /></div>
			</header>
			<p>«{b.text}»</p>
			<p class="terms faint">{b.prepay.toLocaleString('uk-UA')} ₴ одразу · {(b.fee - b.prepay).toLocaleString('uk-UA')} ₴ — коли скаже «беру» · {TIER_NAME[b.tier]}{#if b.second} · вирішують двоє: {b.client.name} і {b.second.name}{/if}{#if b.budget} · бюджет на рекламу {b.budget.toLocaleString('uk-UA')} ₴{/if}</p>
			<button class="btn primary" disabled={locked || live.busy} onclick={() => live.start({ briefId: b.id })}>Взяти бриф</button>
		</article>
	{:else}
		<p class="muted">На сьогодні брифів нема. Дай команді вихідний.</p>
	{/each}


</section>

{#if custom}
	<Modal title="Свій бриф" onClose={() => (custom = false)}>
		<div class="form">
			{#each FIELDS as f}
				<label class="label" for="f-{f.key}">{f.label}</label>
				{#if f.key === 'business'}
					<input id="f-{f.key}" type="text" maxlength="160" placeholder={f.hint} bind:value={form[f.key]} />
				{:else}
					<textarea id="f-{f.key}" rows="2" maxlength="400" placeholder={f.hint} bind:value={form[f.key]}></textarea>
				{/if}
			{/each}
			<p class="faint small">Чек на твоєму рівні — {CUSTOM_FEE[tierOf(g.reputation)].toLocaleString('uk-UA')} ₴, 20% одразу. Клієнт тут ти: сам дивишся роботу і сам пишеш правки.</p>
			{#if live.error}<p class="err">{live.error}</p>{/if}
			<div class="row">
				<button class="btn ghost" onclick={() => (custom = false)}>Скасувати</button>
				<button class="btn primary" disabled={locked || live.busy || form.business.trim().length < 3} onclick={async () => { if (await live.start({ custom: form })) { custom = false; form = empty(); } }}>Взяти бриф</button>
			</div>
		</div>
	</Modal>
{/if}

<style lang="scss">
	.terms {
		font-size: 12.5px;
		font-family: var(--pixel);
	}
	.wrap {
		display: grid;
		gap: 10px;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.sticky {
		position: sticky;
		top: 50px;
		z-index: 3;
		background: var(--bg);
		padding: 4px 0 6px;
	}
	@media (max-width: 859px) {
		.sticky {
			top: -4px;
		}
	}
	.form {
		display: grid;
		gap: 6px;
	}
	h2 {
		font-size: 18px;
	}
	.brief {
		padding: 12px 14px;
		display: grid;
		gap: 10px;
	}
	header {
		display: flex;
		gap: 10px;
		align-items: center;
	}
	.who {
		flex: 1;
		min-width: 0;
	}
	.client {
		font-family: var(--pixel);
		font-weight: 600;
		font-size: 16px;
	}
	.role {
		font-family: var(--font);
		font-size: 13px;
		color: var(--text-3);
	}
	.biz {
		font-size: 13px;
	}
	.fee {
		color: var(--human);
		font-family: var(--pixel);
		font-size: 17px;
		white-space: nowrap;
	}
	p {
		font-size: 14px;
		color: var(--text-2);
	}
	.row {
		display: flex;
		gap: 8px;
		justify-content: flex-end;
	}
	.err {
		color: var(--bad);
	}
	.small {
		font-size: 12px;
	}
</style>
