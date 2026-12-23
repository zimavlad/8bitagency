<script lang="ts">
	import type { Live } from '$lib/live.svelte';
	import { CONTENT, CORE, TIER_NAME, type RunPhase, type StepKey } from '$lib/types';
	import Avatar from './Avatar.svelte';
	import ElementCard from './ElementCard.svelte';
	import Icon from './Icon.svelte';
	import Modal from './Modal.svelte';
	import Num from './Num.svelte';
	import PixelLogo from './PixelLogo.svelte';

	let { live, waiting, onOpen }: { live: Live; waiting: boolean; onOpen: () => void } = $props();
	/** Поки клієнт говорить, панель не видає його вердикту. */
	const run = $derived(live.view!);

	/** Три великі етапи замість дрібних кроків; деталі — у «Що було». */
	const STAGES = ['Бренд-платформа', 'Комунікація', 'Оплата'];
	const COMMS: RunPhase[] = ['content', 'images', 'player_content', 'rework_content', 'client_content', 'client_decision_content'];
	const phase = $derived(run.phase === 'stuck' && run.stuck ? run.stuck.phase : run.phase);
	const alert = $derived(run.event?.kind === 'alert');
	const stopped = $derived(run.phase === 'stuck' || run.phase === 'failed');
	const stageIdx = $derived(phase === 'done' || phase === 'failed' ? 2 : COMMS.includes(phase) ? 1 : 0);
	const HISTORY: { key: StepKey; title: string }[] = [
		{ key: 'strategy', title: 'Стратегія: розбір і порада колег' },
		{ key: 'name', title: 'Ідея, назва й слоган: усі варіанти' },
		{ key: 'logo', title: 'Знак: усі версії' },
		{ key: 'you_core', title: 'Твої правки до платформи' },
		{ key: 'client_core', title: 'Клієнт про платформу' },
		{ key: 'content', title: 'Комунікація' },
		{ key: 'you_content', title: 'Твої правки до комунікації' },
		{ key: 'client_content', title: 'Клієнт про комунікацію' },
		{ key: 'done', title: 'Оплата' }
	];
	let history = $state(false);
	// Смужка поточного кроку: заповнюється за очікуваний час кроку, щоб було видно, що команда працює.
	let now = $state(Date.now());
	$effect(() => {
		const t = setInterval(() => (now = Date.now()), 250);
		return () => clearInterval(t);
	});
	const task = $derived(run.task);
	// рівна смужка: зроблені кроки + частка поточного (наближається до кінця кроку, але не перестрибує)
	const part = $derived(task && task.pace ? 1 - Math.exp(-(now - task.at) / task.pace) : 0);
	const fill = $derived(task ? Math.min(100, ((task.done + Math.min(0.92, part)) / task.total) * 100) : 0);
	const coreIds = $derived(CORE.filter((id) => run.elements[id]));
	const contentIds = $derived(CONTENT.filter((id) => run.elements[id]));
	const busy = $derived(run.phase !== 'done' && !stopped && !waiting);
</script>

<section class="wrap">
	<header class="brief">
		<Avatar who="client" client={run.brief.client} size={44} />
		<div class="bw">
			<div class="client">{run.brief.client.name}{#if run.brief.client.role}<span class="role">, {run.brief.client.role}</span>{/if}</div>
			<div class="faint biz">{run.brief.client.business}</div>
		</div>
		<div class="fee">
			<span class="num"><Num value={run.brief.fee} width={6} suffix=" ₴" /></span>
			<span class="faint tiny">передплата {run.brief.prepay} ₴</span>
		</div>
	</header>
	<p class="muted quote">«{run.brief.text}»</p>
	<p class="faint tiny">Рівень {run.brief.tier}: {TIER_NAME[run.brief.tier]}</p>

	<ol class="stages" aria-label="Етапи брифу">
		{#each STAGES as st, i}
			<li class:done={i < stageIdx} class:now={i === stageIdx}><span class="px">{i + 1}. {st}</span></li>
		{/each}
	</ol>

	{#if task && !waiting && !stopped && !alert}
		<div class="task panel" aria-live="polite">
			<div class="tl"><span>{task.label || run.status}</span><span class="faint px">крок {Math.min(task.done + 1, task.total)} з {task.total}</span></div>
			<div class="track"><b style:width="{fill}%"></b>{#each Array(Math.max(0, task.total - 1)) as _, i}<i style:left="{((i + 1) / task.total) * 100}%"></i>{/each}</div>
		</div>
	{/if}
	{#if run.steps.length}<button class="btn sm ghost hist" onclick={() => (history = true)}><Icon name="eye" size={14} />Що було</button>{/if}

	<!-- Про тривогу написано на сцені; тут той самий рядок не повторюємо. -->
	{#if !alert || run.paused}
		<div class="status panel" class:gold={waiting} aria-live="polite">
			{#if run.paused}<Icon name="pause" size={16} />{:else if busy}<span class="spin" aria-hidden="true"></span>{/if}
			<span>{run.paused ? 'Пауза' : stopped ? 'Крок не вдався' : run.status}</span>
			{#if run.paused}<button class="btn sm primary go" onclick={() => live.pause(false)}><Icon name="play" size={14} />Продовжити</button>{/if}
		</div>
	{/if}
	{#if waiting}<button class="btn human wide" onclick={onOpen}><Icon name="play" size={16} />Твій хід</button>{/if}
	{#if run.error && !stopped}<p class="err">{run.error}</p>{/if}
	{#if live.error}<p class="err">{live.error}</p>{/if}

	{#if coreIds.length}
		<h3>Бренд-платформа</h3>
		{#each coreIds as id (id)}<ElementCard el={run.elements[id]!} brand={run.elements.name?.text ?? ''} />{/each}
	{/if}
	{#if contentIds.length}
		<h3>Комунікація</h3>
		{#each contentIds as id (id)}<ElementCard el={run.elements[id]!} brand={run.elements.name?.text ?? ''} />{/each}
	{/if}

	{#if !run.result}
		<button class="btn ghost sm drop" onclick={() => (stopped || confirm('Кинути проєкт? Лишиться тільки передплата. Репутація й мораль просядуть.')) && live.act({ action: 'drop' })}><Icon name="x" size={14} />{stopped ? 'Кинути' : 'Кинути проєкт'}</button>
	{/if}

	<p class="faint tiny">{run.demo ? 'Демо: відповідає підставна модель, грошей не коштує.' : `Claude · викликів ${run.calls} · $${run.costUsd.toFixed(3)}${run.imagesUsd ? ` · картинки $${run.imagesUsd.toFixed(2)}` : ''}`}</p>
</section>

{#if history}
	<Modal title="Що було" onClose={() => (history = false)}>
		{#each HISTORY as h}
			{@const rec = run.steps.find((x) => x.key === h.key)}
			{#if rec}
				<section class="rec paper">
					<h3>{h.title}</h3>
					{#if rec.logos?.length}
						<div class="logos">{#each rec.logos as l, i}<figure><PixelLogo logo={l} size={72} /><figcaption class="faint tiny">версія {i + 1}</figcaption></figure>{/each}</div>
					{/if}
					<ul>{#each rec.lines as l}<li class:chosen={l.startsWith('Обрано')}>{l}</li>{/each}</ul>
				</section>
			{/if}
		{/each}
	</Modal>
{/if}

<style lang="scss">
	.wrap {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
	}
	.brief {
		display: flex;
		gap: 10px;
		align-items: center;
	}
	.bw {
		flex: 1;
		min-width: 0;
	}
	.client {
		font-family: var(--pixel);
		font-weight: 600;
		font-size: 18px;
	}
	.role {
		font-family: var(--font);
		font-size: 13px;
		font-weight: 400;
		color: var(--text-3);
	}
	.biz {
		font-size: 13px;
	}
	.tiny {
		font-size: 12px;
	}
	.quote {
		font-size: 14px;
		white-space: pre-line;
	}
	.fee {
		white-space: nowrap;
		display: grid;
		justify-items: end;
		font-family: var(--pixel);
		font-size: 17px;
	}
	h3 {
		font-size: 15px;
		color: var(--text-2);
		margin-top: 6px;
	}
	.stages {
		list-style: none;
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 4px;
		li {
			font-size: 13px;
			padding: 4px 6px 5px;
			text-align: center;
			border: 2px solid var(--line);
			background: #17191e;
			color: var(--text-3);
			&.done {
				color: var(--text-2);
				border-color: var(--line-hi);
			}
			&.now {
				border-color: var(--accent);
				color: var(--accent);
			}
		}
	}
	.task {
		padding: 9px 12px 11px;
		display: grid;
		gap: 7px;
		font-size: 14px;
	}
	.tl {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		.px {
			white-space: nowrap;
			font-size: 13px;
		}
	}
	.track {
		position: relative;
		height: 14px;
		background: #2a2e36;
		border: 2px solid #0c0d10;
		b {
			position: absolute;
			left: 0;
			top: 0;
			bottom: 0;
			background: var(--accent);
			transition: width 250ms linear;
		}
		i {
			position: absolute;
			top: 0;
			bottom: 0;
			width: 2px;
			background: #0c0d10;
		}
	}
	.hist {
		justify-self: start;
	}
	.status {
		display: flex;
		gap: 10px;
		align-items: center;
		padding: 9px 12px;
		font-size: 14px;
	}
	.go {
		margin-left: auto;
	}
	.spin {
		width: 10px;
		height: 10px;
		background: var(--accent);
		animation: blink 0.8s steps(2) infinite;
	}
	@keyframes blink {
		50% {
			opacity: 0.2;
		}
	}
	.err {
		color: var(--bad);
		font-size: 14px;
	}
	.drop {
		justify-self: start;
	}
	.logos {
		display: flex;
		gap: 10px;
		flex-wrap: wrap;
		figure {
			display: grid;
			gap: 2px;
			justify-items: center;
		}
	}
	.rec {
		padding: 10px 12px;
		display: grid;
		gap: 6px;
		font-size: 14px;
		h3 {
			font-size: 15px;
		}
		ul {
			list-style: none;
			display: grid;
			gap: 4px;
		}
		li.chosen {
			font-weight: 600;
		}
	}
</style>
