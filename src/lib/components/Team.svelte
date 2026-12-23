<script lang="ts">
	import type { Live } from '$lib/live.svelte';
	import { ROLE_NAME, ROLES, TIER_NAME, UPGRADES, UPGRADE_COST, UPGRADE_EFFECT, UPGRADE_NAME, dailyCost, tierOf, type Role } from '$lib/types';
	import { PROFILE } from '$lib/team';
	import Avatar from './Avatar.svelte';
	import Bar from './Bar.svelte';
	import Icon from './Icon.svelte';

	let { live, onRest, onOpen }: { live: Live; onRest: () => void; onOpen: (r: Role) => void } = $props();
	const g = $derived(live.game!);
	const run = $derived(live.run && live.run.phase !== 'done' && live.run.phase !== 'failed' ? live.run : null);
	const tier = $derived(tierOf(g.reputation));
	/** Картка показує шкали; біографія й решта — по кліку. */
	let openRole = $state<Role | null>(null);


	let editing = $state<'claude' | 'gemini' | null>(null);
	let amount = $state('');
	async function saveBalance() {
		if (editing && (await live.gameAction({ action: 'balance', provider: editing, usd: Number(amount.replace(',', '.')) }))) editing = null;
	}
	const left = (p: 'claude' | 'gemini') => Math.max(0, g.ledger[p].usd - g.ledger[p].spent);
</script>

<section class="wrap">
	<h2>Команда</h2>
	<p class="faint small">Рівень {tier}: {TIER_NAME[tier]} · щодня −{dailyCost(g.reputation, g.team).toLocaleString('uk-UA')} ₴ оренди й зарплат</p>
	{#each ROLES as r}
		{@const a = run ? run.agents[r] : { burnout: g.burnout[r], morale: g.morale[r], hp: g.hp[r], doing: 'між брифами' }}
		<button class="member panel" onclick={() => (openRole = openRole === r ? null : r)} aria-expanded={openRole === r}>
			<Avatar who={r} size={52} />
			<div class="mb">
				<div class="top"><span class="name">{g.team[r].grade}-{ROLE_NAME[r].toLowerCase()}</span><span class="faint doing">{g.sick?.includes(r) ? 'на лікарняному' : g.team[r].sulk ? (r === 'strategist' ? 'ображена' : 'ображений') : a.doing}</span></div>
				<p class="faint small">Проєктів: {g.team[r].done}{g.team[r].grade === 'junior' ? '/5 до розмови «я вже middle»' : ''}</p>
				<Bar label="Здоровʼя" value={a.hp} kind="hp" />
				<Bar label="Стрес" value={a.burnout} kind="stress" />
				<Bar label="Мораль" value={a.morale} kind="morale" />
				{#if openRole === r}
					<p class="small bio">{PROFILE[r].bio}</p>
					<p class="faint small"><span class="k">Сильна сторона:</span> {PROFILE[r].strong}</p>
					<p class="faint small"><span class="k">Слабке місце:</span> {PROFILE[r].weak}</p>
					{#if live.kb?.[r]}<p class="faint small"><span class="k">Бібліотека:</span> {live.kb[r]} файлів у базі Джіпітенка</p>{/if}
					{#if run}<span class="link faint small" role="link" tabindex="0" onclick={(e) => { e.stopPropagation(); onOpen(r); }} onkeydown={(e) => e.key === 'Enter' && onOpen(r)}>Що думає зараз</span>{/if}
				{:else}
					<span class="faint small more">Детальніше</span>
				{/if}
			</div>
		</button>
	{/each}

	<div class="controls">
		<button class="btn" disabled={!!g.activeRun || live.busy || g.bankrupt} onclick={onRest} title={g.activeRun ? 'Посеред брифу ніхто не піде' : ''}><Icon name="door" size={16} />Вихідний для всіх</button>
	</div>

	<h2 class="mt">Офіс</h2>
	<div class="shop">
		{#each UPGRADES as id}
			{@const has = !!g.upgrades?.includes(id)}
			<div class="up panel" class:dim={has}>
				<div class="un"><span class="px">{UPGRADE_NAME[id]}</span><span class="faint small">{UPGRADE_EFFECT[id]}</span></div>
				{#if has}<span class="own" title="Уже в офісі"><Icon name="check" size={16} /></span>{:else}
					<span class="num">{UPGRADE_COST[id].toLocaleString('uk-UA')} ₴</span>
					<button class="btn sm human" disabled={live.busy || g.bankrupt || g.money < UPGRADE_COST[id]} onclick={() => live.gameAction({ action: 'buy', item: id })}>Купити</button>
				{/if}
			</div>
		{/each}
	</div>

	<h2 class="mt">Рахунки API</h2>
	<div class="balances">
		{#each ['claude', 'gemini'] as const as p}
			<div class="bal panel">
				<span class="label">{p === 'claude' ? 'Claude' : 'Gemini'}</span>
				<span class="num">≈ ${left(p).toFixed(2)}</span>
				<span class="faint small">з ${g.ledger[p].usd.toFixed(2)} на {g.ledger[p].at}, витрачено ${g.ledger[p].spent.toFixed(2)}</span>
				{#if editing === p}
					<div class="row"><input type="text" inputmode="decimal" placeholder="залишок, $" bind:value={amount} /><button class="btn sm primary" onclick={saveBalance}>Ок</button></div>
				{:else if live.access.owner}
					<button class="link faint" onclick={() => { editing = p; amount = ''; }}>оновити з консолі</button>
				{/if}
			</div>
		{/each}
	</div>
	<a class="link faint" href="/owner">{live.access.owner ? 'Режим власника' : 'Вхід для власника'}</a>
</section>

<style lang="scss">
	.own {
		color: var(--accent);
	}
	.wrap {
		display: grid;
		gap: 10px;
	}
	h2 {
		font-size: 18px;
		&.mt {
			margin-top: 8px;
		}
	}
	.controls {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
	.balances {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
	}
	.bal {
		padding: 8px 10px;
		display: grid;
		gap: 3px;
		.num {
			font-size: 17px;
		}
		input {
			padding: 6px 8px;
		}
	}
	.shop {
		display: grid;
		gap: 6px;
	}
	.up {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 7px 10px;
		min-height: 50px;
		.px {
			font-size: 15px;
		}
		.num {
			white-space: nowrap;
		}
	}
	.un {
		flex: 1;
		min-width: 0;
		display: grid;
		line-height: 1.3;
	}
	.row {
		display: flex;
		gap: 6px;
	}
	.member {
		padding: 10px;
		display: flex;
		gap: 12px;
		text-align: left;
		align-items: flex-start;
	}
	.mb {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 5px;
	}
	.top {
		display: flex;
		gap: 8px;
		align-items: baseline;
	}
	.name {
		font-family: var(--pixel);
		font-weight: 600;
		font-size: 16px;
	}
	.doing {
		font-size: 13px;
		margin-left: auto;
		text-align: right;
	}
	.small {
		font-size: 12.5px;
	}
	.bio {
		color: var(--text-2);
	}
	.k {
		font-family: var(--pixel);
		color: var(--text-2);
	}
	.link {
		justify-self: start;
		font-size: 12px;
		text-decoration: underline;
		text-underline-offset: 3px;
	}


</style>
