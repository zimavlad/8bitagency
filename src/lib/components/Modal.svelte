<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { opened } from '$lib/windows';
	import Icon from './Icon.svelte';

	/** Ігрове вікно поверх офісу. onClose — хрестик/тло/Esc; без нього вікно чекає рішення. foot — кнопки, що не прокручуються разом із вмістом. */
	let { title, onClose, closeLabel = 'Закрити', wide = false, size = wide ? 'wide' : 'normal', children, head, foot }: { title: string; onClose?: () => void; closeLabel?: string; wide?: boolean; size?: 'normal' | 'mid' | 'wide' | 'full'; children: Snippet; head?: Snippet; foot?: Snippet } = $props();
	onMount(() => opened({ close: () => onClose?.() }));
</script>

<div class="back" role="presentation" onclick={() => onClose?.()}></div>
<div class="modal panel pop {size}" role="dialog" aria-modal="true" aria-label={title}>
	<header>
		{#if head}{@render head()}{/if}
		<h2>{title}</h2>
		{#if onClose}<button class="btn ghost sm x" onclick={onClose} aria-label={closeLabel} title={closeLabel}><Icon name="x" size={16} /></button>{/if}
	</header>
	<div class="body">{@render children()}</div>
	{#if foot}<footer>{@render foot()}</footer>{/if}
</div>

<style lang="scss">
	.back {
		position: fixed;
		inset: 0;
		background: rgba(8, 9, 12, 0.55);
		z-index: 30;
	}
	.modal {
		position: fixed;
		z-index: 31;
		left: 50%;
		top: 50%;
		transform: translate(-50%, -50%);
		width: min(480px, calc(100vw - 24px));
		max-height: calc(100dvh - 32px);
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		grid-template-columns: minmax(0, 1fr);
		padding: 14px 16px 16px;
		gap: 12px;
		&.mid {
			width: min(640px, calc(100vw - 24px));
		}
		&.wide {
			width: min(1000px, calc(100vw - 24px));
		}
		&.full {
			width: min(1240px, calc(100vw - 24px));
			max-height: calc(100dvh - 16px);
		}
	}
	.pop {
		animation: none;
	}
	/* телефон: вікно в межах видимої частини екрана, навіть коли відкрита клавіатура */
	@media (max-width: 859px) {
		.modal {
			top: calc(var(--vv-top, 0px) + 8px);
			transform: translateX(-50%);
			&,
			&.mid,
			&.wide,
			&.full {
				width: calc(100vw - 16px);
				max-height: calc(var(--vv-h, 100dvh) - 16px);
			}
			footer :global(.btn) {
				flex: 1 1 auto;
				padding: 0 8px 2px;
				gap: 6px;
				font-size: 14px;
			}
		}
	}
	header {
		display: flex;
		align-items: center;
		gap: 10px;
		h2 {
			flex: 1;
			font-size: 20px;
			line-height: 1.2;
		}
	}
	.x {
		padding: 0 8px 2px;
	}
	.body {
		overflow: auto;
		display: grid;
		gap: 12px;
		align-content: start;
		min-height: 0;
	}
	:global(.fitting),
	:global(.fitting *) {
		transition: none !important;
	}
	footer {
		display: flex;
		gap: 8px;
		justify-content: flex-end;
		align-items: center;
		flex-wrap: wrap;
	}
</style>
