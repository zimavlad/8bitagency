<script lang="ts">
	import type { CoreCard, Stamp } from '$lib/types';
	import { fit } from './fit';
	import InkStamp from './InkStamp.svelte';
	import PixelLogo from './PixelLogo.svelte';

	/**
	 * Після переробки під клієнта: картка команди, на неї лягає репліка клієнта штампом,
	 * змінені рядки закреслюються цілком, під ними зʼявляються нові. Клік будь-де — одразу кінець.
	 * play=false — кінцевий стан без анімації. Дрібні зміни (stamp.full=false) — коротке зведення.
	 */
	let { stamp, taken = [], play = false, onLand, onEnd }: { stamp: Stamp; /** Правки цього кола, які взяли в роботу. */ taken?: string[]; play?: boolean; onLand?: () => void; onEnd?: () => void } = $props();

	type Field = 'idea' | 'how' | 'positioning';
	const ROWS: { key: Field; title: string }[] = [
		{ key: 'idea', title: 'Ідея' },
		{ key: 'how', title: 'Як живе' },
		{ key: 'positioning', title: 'Позиціонування' }
	];
	const norm = (x = '') => x.trim().replace(/\s+/g, ' ');
	const was = $derived(stamp.before);
	const now = $derived(stamp.after);
	const diff = (k: keyof CoreCard) => (k === 'logo' ? JSON.stringify(was.logo) !== JSON.stringify(now.logo) : norm(was[k] as string) !== norm(now[k] as string));
	/** На картці все те саме (правка була про дрібницю, якої тут не видно): тоді показуємо, що ідея ціла і що ще робили, крім правки на штампі. */
	const same = $derived(!(['name', 'slogan', 'logo', 'idea', 'how', 'positioning'] as const).some(diff));
	const rest = $derived(same ? taken.filter((t) => !t.startsWith(stamp.line.replace(/…$/, ''))) : []);
	const rows = $derived(ROWS.filter((r) => (norm(was[r.key]) || norm(now[r.key])) && (stamp.full || diff(r.key) || (same && r.key === 'idea'))));

	/** 0 — картка команди, 1 — штамп ліг, 2 — старе закреслено, 3 — видно нове. */
	const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	// Програємо раз, при появі: далі зміна play нічого не перезапускає.
	// svelte-ignore state_referenced_locally
	const live = play && stamp.full && !reduced;
	let step = $state(live ? 0 : 3);
	const timers: ReturnType<typeof setTimeout>[] = [];
	function finish() {
		timers.splice(0).forEach(clearTimeout);
		if (step === 0) onLand?.();
		step = 3;
		onEnd?.();
	}
	$effect(() => {
		if (!live) return;
		timers.push(
			setTimeout(() => { step = 1; onLand?.(); }, 900),
			setTimeout(() => (step = 2), 1500),
			setTimeout(finish, 2300)
		);
		return () => timers.splice(0).forEach(clearTimeout);
	});
	/** Перший клік лише дограє сцену: випадково «Показати клієнту» не натиснеться. */
	function skip(e: MouseEvent) {
		if (step === 3) return;
		e.preventDefault();
		e.stopPropagation();
		finish();
	}
</script>

<svelte:window onclickcapture={skip} />

{#snippet line(cls: string, a: string, b: string, changed: boolean)}
	{#if changed && a}<span class="old {cls}" class:cut={step >= 2}><s>{a}</s></span>{/if}
	{#if changed ? b : a}<span class={cls} class:fresh={changed} class:off={changed && step < 3}>{changed ? b : a}</span>{/if}
{/snippet}

<section class="card paper" class:short={!stamp.full} use:fit>
	<div class="top">
		<div class="logos">
			{#if diff('logo') && was.logo}
				<span class="lg" class:gone={step >= 2}><PixelLogo logo={was.logo} size={stamp.full ? 84 : 72} /></span>
				{#if now.logo}<span class="lg" class:off={step < 3}><PixelLogo logo={now.logo} size={stamp.full ? 84 : 72} /></span>{/if}
			{:else if now.logo}<PixelLogo logo={now.logo} size={84} />{/if}
		</div>
		<div class="nm">
			{@render line('px name', was.name, now.name, diff('name'))}
			{@render line('slogan', was.slogan && `«${was.slogan}»`, now.slogan && `«${now.slogan}»`, diff('slogan'))}
		</div>
		<div class="mark">{#if stamp.line}{#key step >= 1}<span class:ghost={step < 1}><InkStamp text={stamp.line} land={live && step >= 1} /></span>{/key}{/if}</div>
	</div>
	{#if rows.length || (diff('logo') && now.logoText) || rest.length}
		<dl>
			{#each rows as r (r.key)}
				<dt class="px">{r.title}</dt>
				<dd class={r.key}>{@render line('', was[r.key], now[r.key], diff(r.key))}</dd>
			{/each}
			{#if diff('logo') && now.logoText}
				<dt class="px" class:off={step < 3}>Знак</dt>
				<dd class:off={step < 3}>{now.logoText}</dd>
			{/if}
			{#if rest.length}
				<dt class="px">Ще зробили</dt>
				<dd>{#each rest as t}<span>{t}</span>{/each}</dd>
			{/if}
		</dl>
	{/if}
</section>

<style lang="scss">
	.card {
		--k: 1;
		padding: calc(16px * var(--k)) 18px;
		display: grid;
		gap: calc(14px * var(--k));
	}
	.top {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) minmax(0, 270px);
		gap: 16px;
		align-items: center;
	}
	.logos {
		display: flex;
		gap: 8px;
	}
	.lg {
		position: relative;
		display: block;
		&.gone {
			opacity: 0.55;
			&::after {
				content: '';
				position: absolute;
				inset: 0;
				background: linear-gradient(to top right, transparent calc(50% - 2px), #b8362b calc(50% - 2px) calc(50% + 2px), transparent calc(50% + 2px));
			}
		}
	}
	.nm {
		display: grid;
		gap: 3px;
		min-width: 0;
	}
	.name {
		font-size: calc(26px * var(--k));
		line-height: 1.15;
		overflow-wrap: anywhere;
	}
	.slogan {
		font-size: calc(17px * var(--k));
		font-weight: 500;
		line-height: 1.35;
	}
	/* місце під штамп зайняте одразу, щоб вікно не стрибнуло, коли він ляже */
	.ghost {
		visibility: hidden;
	}
	.mark {
		padding: 10px 6px;
		--ink-size: calc(16px * var(--k));
	}
	dl {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: calc(9px * var(--k)) 14px;
		line-height: 1.4;
		font-size: calc(14px * var(--k));
		dt {
			color: var(--text-3);
			padding-top: 1px;
		}
		dd {
			display: grid;
			gap: 3px;
		}
		.idea {
			font-size: calc(16px * var(--k));
			font-weight: 500;
		}
	}
	/* рядок закреслюється цілком: лінія тягнеться через усі переноси */
	.old s {
		text-decoration: none;
		background: linear-gradient(#b8362b, #b8362b) no-repeat 0 56% / 0% 2px;
		transition: background-size 420ms steps(12), color 420ms steps(4);
	}
	.old.cut s {
		background-size: 100% 2px;
		color: var(--text-3);
	}
	.fresh,
	.lg {
		transition: opacity 260ms steps(4);
	}
	.off {
		opacity: 0;
	}
	@media (max-width: 859px) {
		.card {
			padding: 12px;
		}
		.top {
			grid-template-columns: auto minmax(0, 1fr);
			gap: 12px;
		}
		.mark {
			grid-column: 1 / -1;
			padding: 8px 20px;
		}
		.logos {
			flex-direction: column;
		}
		.name {
			font-size: 22px;
		}
		dl {
			grid-template-columns: minmax(0, 1fr);
			gap: 2px;
			dd {
				margin-bottom: 8px;
			}
		}
	}
</style>
