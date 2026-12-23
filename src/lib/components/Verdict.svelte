<script lang="ts">
	import type { Live } from '$lib/live.svelte';
	import { COMMS_ROUNDS, MAX_CLIENT_ROUNDS } from '$lib/types';
	import { needFor, outlook } from '$lib/picks';
	import { bare } from '$lib/quote';
	import Avatar from './Avatar.svelte';
	import Bar from './Bar.svelte';
	import Icon from './Icon.svelte';
	import Modal from './Modal.svelte';
	import PixelLogo from './PixelLogo.svelte';

	/** Вердикт клієнта: що сказав, скільки правок обовʼязкові і які беремо. Гравець відмічає — настрій міняється наживо. */
	let { live, picks = $bindable([]), onClose }: { live: Live; picks?: number[]; onClose: () => void } = $props();
	const run = $derived(live.run!);
	const v = $derived(run.verdicts.at(-1)!);
	const name = $derived(run.brief.client.name);
	const second = $derived(run.brief.second);
	const e = $derived(run.elements);
	const rework = $derived(v.verdict === 'rework');
	const rounds = $derived(v.rounds ?? Math.max(v.round, v.stage === 'core' ? MAX_CLIENT_ROUNDS : COMMS_ROUNDS));
	/** Це коло — перше після того, як клієнта не почули: він щойно додав ще одне. */
	const grew = $derived.by(() => {
		const prev = run.verdicts.filter((x) => x.stage === v.stage).at(-2);
		return !!v.extra && !!prev && !prev.extra && prev.satisfied === false;
	});

	const n = $derived(v.demands.length);
	const rule = $derived({ vibe: v.vibe, by: v.by, clash: v.clash });
	const need = $derived(v.need ?? needFor(n, v.cringe?.length ?? 0, rule));
	const preview = $derived(rework ? outlook(v.mood, n, picks, v.cringe, rule) : null);
	const mood = $derived(preview ? preview.mood : v.mood);
	/** З пари, що суперечать одна одній, беруть лише одну: «з N» там не досягнути, тож і не пишемо. */
	const count = $derived(need === 0 ? 'можна не брати' : n === 1 ? 'обовʼязкова' : v.clash ? `обовʼязково ${need}, хоч одну від кожного` : need >= n ? 'обовʼязково всі' : `обовʼязково ${need} з ${n}`);
	/** Що буде, якщо віддати саме стільки. Ще одне коло він додає раз на етап, удруге дописує сам. */
	const warn = $derived.by(() => {
		if (!preview || !need) return '';
		const self = run.brief.client.gender === 'f' ? 'сама' : 'сам';
		if (preview.state === 'maybe') return v.extra ? `Якщо це самі дрібниці, серйозну допише ${self}.` : 'Якщо це самі дрібниці, буде ще коло.';
		if (preview.state === 'ok') return '';
		return v.extra ? `Чого не вистачить, допише ${self}.` : 'Не візьмеш обовʼязкові, буде ще коло, і відкинуті повернуться.';
	});
	const groups = $derived(
		v.by && second
			? [name, `${second.name}, ${second.role}`].map((title, who) => ({ title, items: v.demands.map((d, i) => ({ d, i })).filter((x) => (v.by![x.i] ?? 0) === who) })).filter((g) => g.items.length)
			: [{ title: '', items: v.demands.map((d, i) => ({ d, i })) }]
	);

	function toggle(i: number) {
		if (picks.includes(i)) picks = picks.filter((x) => x !== i);
		else {
			const rival = v.clash?.includes(i) ? v.clash.find((x) => x !== i) : undefined;
			picks = [...picks.filter((x) => x !== rival), i];
		}
	}
	/** Усі репліки, що звучали над головою, підряд; про кількість правок — окремо. */
	const lines = $derived(v.lines.map(bare).filter((l) => l && l !== bare(v.vibeLine ?? '')).map((l) => (/[.!?…][»"”]?$/.test(l) ? l : `${l}.`)));
</script>

<Modal title={v.verdict === 'ok' ? `${name} у захваті` : `${name} хоче правок`} size="mid" {onClose} closeLabel="Згорнути, подивитись офіс">
	{#snippet head()}<Avatar who="client" client={run.brief.client} size={48} expr={mood >= 60 ? 'happy' : mood < 40 ? 'angry' : 'neutral'} />{/snippet}
	<div class="line">
		<span class="faint small">{v.stage === 'core' ? 'Бренд-платформа' : 'Комунікація'} · коло {v.round} з {rounds}{grew ? ', одне додалось: минулого разу не почули' : ''}</span>
		<div class="mood"><Bar label="Настрій" value={mood} kind={mood >= 60 ? 'hp' : 'stress'} /></div>
	</div>
	<section class="shown paper">
		{#if e.logo?.logo}<PixelLogo logo={e.logo.logo} size={44} />{/if}
		<div class="st">
			<p><b class="px">{e.name?.text ?? '—'}</b> «{e.slogan?.text ?? ''}»</p>
			{#if v.stage === 'core'}{#if e.idea}<p class="small">{e.idea.text}</p>{/if}{:else}<p class="small">Банер, Threads, Reels, ролик «{e.youtube?.text ?? ''}»</p>{/if}
		</div>
		{#if v.stage === 'content'}
			{#each [e.instagram?.image, e.youtube?.image].filter(Boolean) as src}<img class="th" {src} alt="" />{/each}
		{/if}
	</section>

	<!-- Правки він щойно сказав уголос, і вони ж у списку нижче: тут лише те, чого в списку нема. -->
	{#if !rework || v.vibeLine}
		<section class="said">
			{#if rework}
				<p class="vibe">{bare(v.vibeLine ?? '')}</p>
			{:else}
				<p>{lines.join(' ')}</p>
				{#if v.reaction}<p class="sum">{v.reaction}</p>{/if}
			{/if}
		</section>
	{/if}

	{#if rework}
		<section class="paper want">
			<header><h3>Що хоче змінити</h3><span class="need px">{count}</span></header>
			{#each groups as g}
				{#if g.title}<h4 class="px">{g.title}</h4>{/if}
				{#each g.items as { d, i } (i)}
					<label class="pick" class:on={picks.includes(i)}><input type="checkbox" checked={picks.includes(i)} onchange={() => toggle(i)} /><span>{d}</span></label>
				{/each}
			{/each}
		</section>
		{#if need > 0}<p class="warn small" aria-live="polite">{warn}</p>{/if}
	{/if}

	{#snippet foot()}
		{#if live.error}<p class="err small">{live.error}</p>{/if}
		{#if rework}
			<button class="btn ghost" disabled={live.busy} onclick={() => confirm('Кинути проєкт? Лишиться тільки передплата 20%, решту клієнт не заплатить.') && live.act({ action: 'giveup' })}><Icon name="x" size={16} />Кинути проєкт</button>
			<button class="btn primary" disabled={live.busy || (!picks.length && need > 0)} onclick={() => live.act({ action: 'retry', picks: [...picks].sort((a, b) => a - b) })}>
				{#if !picks.length && need === 0}<Icon name="check" size={16} />Лишаємо як є{:else}<Icon name="reset" size={16} />Ще коло: беремо {picks.length}{v.clash ? '' : ` з ${n}`}{/if}
			</button>
		{:else if v.stage === 'core'}
			<button class="btn primary" disabled={live.busy} onclick={() => live.act({ action: 'continue' })}><Icon name="check" size={16} />Далі: комунікація</button>
		{:else}
			<button class="btn primary" disabled={live.busy} onclick={() => live.act({ action: 'continue' })}><Icon name="coin" size={16} />Отримати оплату</button>
		{/if}
	{/snippet}
</Modal>

<style lang="scss">
	.small {
		font-size: 13px;
	}
	.line {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 4px 20px;
		flex-wrap: wrap;
	}
	.mood {
		flex: 0 1 300px;
		margin-left: auto;
		@media (max-width: 859px) {
			margin-left: 0;
		}
	}
	.shown {
		display: flex;
		gap: 10px;
		align-items: center;
		padding: 7px 10px;
		font-size: 14px;
		line-height: 1.4;
		.st {
			flex: 1;
			min-width: 0;
		}
		b {
			font-size: 16px;
		}
		.th {
			height: 44px;
			max-width: 80px;
			image-rendering: pixelated;
			border: 2px solid var(--paper-ink);
		}
		/* телефон: назві потрібна вся ширина, а картинки такого розміру там однаково не роздивитись */
		@media (max-width: 859px) {
			.th {
				display: none;
			}
		}
	}
	/* та сама картка, що бабл клієнта в офісі */
	.said {
		display: grid;
		gap: 3px;
		padding: 8px 12px 9px;
		background: #fde6dc;
		border: 2px solid #a3392b;
		color: var(--paper-ink);
		font-size: 14px;
		line-height: 1.4;
		.vibe {
			font-weight: 600;
			font-size: 15px;
		}
		.sum {
			color: #6d3a30;
		}
	}
	.want {
		padding: 10px 12px;
		display: grid;
		gap: 7px;
		header {
			display: flex;
			justify-content: space-between;
			align-items: center;
			gap: 4px 10px;
			flex-wrap: wrap;
		}
		h3 {
			font-size: 15px;
		}
		h4 {
			font-size: 14px;
			color: var(--text-2);
		}
	}
	.need {
		padding: 1px 8px 2px;
		background: var(--human);
		color: var(--human-ink);
		font-size: 14px;
	}
	.pick {
		display: flex;
		gap: 10px;
		align-items: flex-start;
		cursor: pointer;
		font-size: 14.5px;
		line-height: 1.4;
		input {
			appearance: none;
			flex: 0 0 auto;
			width: 18px;
			height: 18px;
			margin-top: 1px;
			border: 2px solid var(--paper-ink);
			background: #fffaf0;
			cursor: pointer;
			&:checked {
				/* піксельна галочка 7×7 у стилі гри */
				background: #4f8f4a url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='7' height='7' shape-rendering='crispEdges' fill='%23fff'%3E%3Cpath d='M6 1h1v2H6zM5 2h1v2H5zM4 3h1v2H4zM3 4h1v2H3zM2 5h1v1H2zM1 4h1v2H1zM0 3h1v2H0z'/%3E%3C/svg%3E") center / 14px no-repeat;
			}
			&:focus-visible {
				outline-color: var(--paper-ink);
			}
		}
		&:not(.on) span {
			color: var(--text-2);
		}
	}
	.warn {
		color: var(--text-2);
		/* місце під рядок стоїть і тоді, коли сказати нема чого: вікно не стрибає від галочки */
		min-height: 1.5em;
	}
	.err {
		flex: 1 1 100%;
		color: var(--bad);
	}
</style>
