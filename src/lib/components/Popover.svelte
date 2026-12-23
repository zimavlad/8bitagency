<script lang="ts">
	import type { Live } from '$lib/live.svelte';
	import { GRADE_NAME, PIZZA_COST, REST, REST_SOFA, ROLE_NAME, ROLES, dailyCost, type Role } from '$lib/types';
	import { PROFILE } from '$lib/team';
	import Avatar from './Avatar.svelte';
	import Bar from './Bar.svelte';
	import Icon from './Icon.svelte';

	/** Маленьке вікно біля того, на що клікнули в офісі: хто це, як почувається і що можна зробити. */
	type Target = Role | 'client' | 'coffee' | 'pizza' | 'door';
	let { live, what, x, y, w, h, onClose, onThoughts, onRest, onBrew }: { live: Live; what: Target; x: number; y: number; w: number; h: number; onClose: () => void; onThoughts: (who: Role | 'client') => void; onRest: () => void; onBrew: () => void } = $props();

	const g = $derived(live.game!);
	const run = $derived(live.run && live.run.phase !== 'done' && live.run.phase !== 'failed' ? live.run : null);
	const role = $derived((ROLES as string[]).includes(what) ? (what as Role) : null);
	const stats = $derived(role ? (run ? run.agents[role] : { burnout: g.burnout[role], morale: g.morale[role], hp: g.hp[role], doing: 'між брифами' }) : null);
	const mood = $derived(live.view?.verdicts.at(-1)?.mood);
	const rest = $derived(g.upgrades?.includes('sofa') ? REST_SOFA : REST);
	/** З кращою кавоваркою перша кава дня — без стресу. */
	const easy = $derived(!!g.upgrades?.includes('coffee') && !(g.perks.day === g.day && g.perks.coffees));
	const sick = $derived(!!role && !!g.sick?.includes(role));
	const praised = $derived(!!role && g.perks.praised.includes(role));


	// Вікно біля кліку, але в межах сцени.
	const W = 270;
	const left = $derived(Math.max(8, Math.min(x - W / 2, w - W - 8)));
	/** h — видима висота сцени: на телефоні знизу шторка. Висоту вікна міряємо: у людини воно вдвічі вище, ніж у кавоварки. */
	let tall = $state(0);
	const PAD = 8;
	const top = $derived(Math.max(PAD, Math.min(y + 16, h - tall - PAD)));

	async function perk(kind: 'coffee' | 'pizza' | 'praise') {
		const ok = await live.gameAction({ action: 'perk', kind, role: role ?? undefined });
		if (ok && kind === 'coffee') onBrew();
		if (!ok && live.error) live.say(live.error);
		onClose();
	}
	const tired = $derived(!!stats && stats.burnout > 60);
</script>

<div class="pop-back" role="presentation" onclick={onClose}></div>
<div class="pv panel pop" style:left="{left}px" style:top="{top}px" style:width="{W}px" style:max-height="{Math.max(120, h - PAD * 2)}px" bind:offsetHeight={tall} role="dialog" aria-label="Що можна зробити">
	{#if role && stats}
		<header>
			<Avatar who={role} size={40} />
			<div><div class="nm">{ROLE_NAME[role]} <span class="grade">{GRADE_NAME[g.team[role].grade]}</span></div><div class="faint small">{sick ? 'на лікарняному' : g.team[role].sulk ? `${role === 'strategist' ? 'ображена' : 'ображений'} до вихідного` : stats.doing}</div></div>
		</header>
		<Bar label="Здоровʼя" value={stats.hp} kind="hp" />
		<Bar label="Стрес" value={stats.burnout} kind="stress" />
		<Bar label="Мораль" value={stats.morale} kind="morale" />
		<p class="small muted">Сильна сторона: {PROFILE[role].strong}.</p>
		<p class="small muted">Любить: {PROFILE[role].likes}.</p>
		<div class="acts">
			<button class="btn sm" onclick={() => onThoughts(role)}><Icon name="eye" size={14} />Думки</button>
			<button class="btn sm human" disabled={praised || live.busy} title={praised ? 'Сьогодні вже хвалив' : tired ? 'Стрес понад 60%: похвала не допоможе, тільки роздратує' : ''} onclick={() => perk('praise')}><Icon name="heart" size={14} />Похвалити</button>
		</div>
	{:else if what === 'client' && live.run}
		<header>
			<Avatar who="client" client={live.run.brief.client} size={40} />
			<div><div class="nm">{live.run.brief.client.name}</div><div class="faint small">{live.run.brief.client.role ?? 'власник бізнесу'}</div><div class="faint small">{live.run.brief.client.business}</div></div>
		</header>
		{#if mood !== undefined}<Bar label="Настрій" value={mood} kind={mood >= 60 ? 'hp' : 'stress'} />{/if}
		<p class="small muted">{live.run.brief.client.archetype}</p>
		<div class="acts"><button class="btn sm" onclick={() => onThoughts('client')}><Icon name="eye" size={14} />Що казав</button></div>
	{:else if what === 'coffee'}
		<div class="nm">Крапельна кавоварка</div>
		<p class="small muted">{easy ? 'Кава всім: мораль +1. Перша сьогодні — без стресу.' : 'Кава всім: мораль +1, але й стрес +1.'}</p>
		<div class="acts"><button class="btn sm primary" disabled={live.busy} onclick={() => perk('coffee')}><Icon name="coffee" size={14} />Зварити каву</button></div>
	{:else if what === 'pizza'}
		<div class="nm">Коробка з-під піци</div>
		<p class="small muted">Замовити ще одну на всіх: мораль +8, −{PIZZA_COST} ₴. Раз на день.</p>
		<div class="acts"><button class="btn sm human" disabled={g.perks.pizza || g.money < PIZZA_COST || live.busy} onclick={() => perk('pizza')}><Icon name="pizza" size={14} />{g.perks.pizza ? 'Сьогодні вже була' : 'Замовити піцу'}</button></div>
	{:else if what === 'door'}
		<div class="nm">Двері</div>
		{#if g.activeRun && run}
			<p class="small muted">Посеред брифу ніхто не піде додому. Спершу закінчи проєкт.</p>
		{:else}
			<p class="small muted">Вихідний: стрес −{rest.stress}, мораль +{rest.morale}, здоровʼя +{rest.hp}, образи забуваються. День минає, оренда й зарплати −{dailyCost(g.reputation, g.team).toLocaleString('uk-UA')} ₴.</p>
			<div class="acts"><button class="btn sm primary" disabled={live.busy || g.bankrupt} onclick={() => { onClose(); onRest(); }}><Icon name="door" size={14} />Відпустити всіх</button></div>
		{/if}
	{/if}
</div>

<style lang="scss">
	.pop-back {
		position: fixed;
		inset: 0;
		z-index: 6;
	}
	.pv {
		position: absolute;
		z-index: 7;
		padding: 10px 12px 12px;
		display: grid;
		gap: 8px;
		overflow: auto;
		overscroll-behavior: contain;
	}
	header {
		display: flex;
		gap: 10px;
		align-items: center;
	}
	.nm {
		font-family: var(--pixel);
		font-size: 17px;
		font-weight: 600;
	}
	.grade {
		font-size: 12px;
		color: var(--human);
		border: 2px solid var(--human);
		padding: 0 4px;
		vertical-align: 2px;
	}
	.small {
		font-size: 13px;
		line-height: 1.4;
	}
	.acts {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}
</style>
