<script lang="ts">
	import type { Live } from '$lib/live.svelte';
	import { ROLES } from '$lib/types';
	import { caseOf } from '$lib/case';
	import { saveCase } from '$lib/board-image';
	import Avatar from './Avatar.svelte';
	import CaseBoard from './CaseBoard.svelte';
	import Icon from './Icon.svelte';
	import Modal from './Modal.svelte';

	/** Фінал: борд «Принесли / Затвердили», під ним дрібно гроші, репутація й команда. */
	let { live, onDone }: { live: Live; onDone: () => void } = $props();
	const run = $derived(live.run!);
	const r = $derived(run.result!);
	const ok = $derived(r.verdict === 'ok');
	const custom = $derived(!!run.brief.custom);
	const final = $derived(caseOf(run));
	const first = $derived(r.first ?? run.first);
	const killer = $derived(custom ? undefined : r.killer ?? run.killer);
	const ideaState = $derived(custom ? undefined : r.ideaState ?? run.ideaState);
	const title = $derived(r.technical ? 'Бриф повернувся у вхідні' : ok ? (custom ? 'Кейс готовий' : 'Клієнт заплатив усе') : 'Проєкт кинуто');
	const fmt = (n: number) => n.toLocaleString('uk-UA');
	const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`).replace('-', '−');

	let saving = $state(false);
	async function save() {
		saving = true;
		if (!(await saveCase({ first, final, killer, ideaState, client: run.brief.client.name, custom }))) live.say('Не вдалось зберегти картинку.');
		saving = false;
	}
</script>

{#snippet sums()}
	<div class="sums" class:full={ok}>
		<span class="kv"><Icon name="coin" size={16} /><b class="num">+{fmt(r.paid)} ₴</b></span>
		<span class="kv" class:neg={r.repDelta < 0}><Icon name="star" size={16} /><b class="num">{sign(r.repDelta)}</b></span>
		{#each ROLES as role}
			<span class="kv who"><Avatar who={role} size={26} />стрес {sign(r.burnoutDelta[role])}, мораль {sign(r.moraleDelta[role])}</span>
		{/each}
	</div>
{/snippet}

<Modal {title} size={ok ? 'full' : 'normal'} onClose={onDone}>
	{#if ok}
		<CaseBoard {final} {first} {killer} {ideaState} {custom} />
	{:else if r.technical}
		<p class="muted">День не минув, репутація та сама.</p>
	{:else}
		{@render sums()}
	{/if}
	{#if r.notes.length && !r.technical}<ul class="notes">{#each r.notes as n}<li><span class="dot bad"></span>{n}</li>{/each}</ul>{/if}
	{#snippet foot()}
		{#if ok}
			{@render sums()}
			<button class="btn" disabled={saving} onclick={save}><Icon name="save" size={16} />Зберегти картинкою</button>
		{/if}
		<button class="btn primary" onclick={onDone}><Icon name="inbox" size={16} />До брифів</button>
	{/snippet}
</Modal>

<style lang="scss">
	.sums {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 16px;
		align-items: center;
		margin-right: auto;
		font-size: 13px;
		color: var(--text-2);
	}
	@media (max-width: 859px) {
		.full .who {
			display: none;
		}
	}
	.kv {
		display: inline-flex;
		gap: 6px;
		align-items: center;
		white-space: nowrap;
		b {
			font-weight: 400;
			font-size: 16px;
			color: var(--text);
		}
		&.neg b {
			color: var(--bad);
		}
	}
	.notes {
		list-style: none;
		display: grid;
		gap: 4px;
		font-size: 13px;
		li {
			display: flex;
			gap: 8px;
			align-items: center;
		}
	}
</style>
