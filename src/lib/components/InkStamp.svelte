<script lang="ts">
	import { bare } from '$lib/quote';

	/** Репліка клієнта штампом: рамка й літери одного чорнила, трохи навскоси. */
	let { text, land = false }: { text: string; land?: boolean } = $props();
</script>

<p class="ink px" class:land><span>{bare(text)}</span></p>

<style lang="scss">
	.ink {
		--c: var(--ink, #b8362b);
		display: block;
		padding: 4px;
		border: 3px solid var(--c);
		color: var(--c);
		transform: rotate(-4deg);
		clip-path: polygon(3px 0, calc(100% - 3px) 0, 100% 3px, 100% calc(100% - 3px), calc(100% - 3px) 100%, 3px 100%, 0 calc(100% - 3px), 0 3px);
		span {
			display: block;
			padding: 5px 9px 7px;
			border: 1px solid var(--c);
			font-size: var(--ink-size, 15px);
			line-height: 1.25;
			text-align: center;
			overflow-wrap: anywhere;
		}
		&.land {
			animation: land 200ms steps(5) both;
		}
	}
	@keyframes land {
		from {
			opacity: 0;
			transform: rotate(-12deg) scale(2);
		}
		to {
			opacity: 1;
			transform: rotate(-4deg) scale(1);
		}
	}
</style>
