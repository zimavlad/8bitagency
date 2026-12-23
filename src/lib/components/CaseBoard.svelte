<script lang="ts">
	import { IDEA_STATE_NAME, type CaseData, type CoreCard, type IdeaState } from '$lib/types';
	import { fit } from './fit';
	import InkStamp from './InkStamp.svelte';
	import PixelLogo from './PixelLogo.svelte';
	import ThreadsMock from './ThreadsMock.svelte';

	/**
	 * Кейс-борд: ліворуч що команда принесла, праворуч що затвердили, між ними — репліка клієнта,
	 * яка вдарила по ідеї найсильніше. Нижче — реклама. Старі кейси без першої версії — одна картка.
	 */
	let { final, first, killer, ideaState, custom = false }: { final: CaseData; first?: CoreCard; killer?: string; ideaState?: IdeaState; custom?: boolean } = $props();
	const card = $derived<CoreCard>({ positioning: final.positioning, idea: final.idea ?? '', how: final.how ?? '', name: final.name, slogan: final.slogan, logo: final.logo });
	const mid = $derived(!custom && !!first && (!!killer || !!ideaState));
</script>

{#snippet side(title: string, c: CoreCard)}
	<section class="card paper">
		<h3>{title}</h3>
		<div class="id">
			{#if c.logo}<PixelLogo logo={c.logo} size={72} />{/if}
			<div>
				<p class="nm px">{c.name}</p>
				{#if c.slogan}<p class="sl">«{c.slogan}»</p>{/if}
			</div>
		</div>
		{#if c.idea}<p class="idea">{c.idea}</p>{/if}
		{#if c.how}<p class="sub">{c.how}</p>{/if}
		{#if c.positioning}<p class="sub">{c.positioning}</p>{/if}
	</section>
{/snippet}

<div class="board" use:fit>
	<div class="duo" class:one={!first} class:mid>
		{#if first}{@render side(custom ? 'Перша версія' : 'Принесли', first)}{/if}
		{#if mid}
			<div class="hit">
				{#if killer}<InkStamp text={killer} />{/if}
				{#if ideaState}<p class="state px {ideaState}">{IDEA_STATE_NAME[ideaState]}</p>{/if}
			</div>
		{/if}
		{@render side(!first ? 'Кейс' : custom ? 'Фінал' : 'Затвердили', card)}
	</div>
	{#if final.instagram || final.youtube || final.threads?.length}
		<div class="ads">
			{#if final.instagram}
				<section class="card paper ig">
					<h3>Банер</h3>
					{#if final.instagram.image}<img src={final.instagram.image} alt="Банер {final.name}" />{/if}
					<p class="sub">{final.instagram.text}</p>
				</section>
			{/if}
			{#if final.youtube}
				<section class="card paper yt">
					<h3>Ролик: {final.youtube.text}</h3>
					{#if final.youtube.image}<img src={final.youtube.image} alt="Розкадровка ролика" />{/if}
					<ol>{#each final.youtube.scenes as sc, i}<li><span class="n px">{i + 1}</span>{sc}</li>{/each}</ol>
				</section>
			{/if}
			{#if final.threads && final.threads.length > 1}
				<section class="card paper th">
					<h3>Threads</h3>
					<ThreadsMock posts={final.threads.slice(1)} brand={final.name} logo={final.logo} />
				</section>
			{/if}
		</div>
	{/if}
</div>

<style lang="scss">
	.board {
		--k: 1;
		display: grid;
		gap: calc(10px * var(--k));
		:global(.feed p) {
			font-size: calc(13px * var(--k));
			line-height: 1.35;
		}
		/* на борді важливий текст, а не вигадані лічильники */
		:global(.feed .meta) {
			display: none;
		}
		:global(.feed .post) {
			padding: calc(7px * var(--k)) 9px;
		}
	}
	.duo {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
		&.mid {
			grid-template-columns: minmax(0, 1fr) 210px minmax(0, 1fr);
		}
		&.one {
			grid-template-columns: 1fr;
		}
	}
	.card {
		padding: calc(9px * var(--k)) 12px;
		display: grid;
		gap: calc(6px * var(--k));
		align-content: start;
		min-width: 0;
	}
	h3 {
		font-size: calc(15px * var(--k));
		color: var(--text-3);
	}
	.id {
		display: flex;
		gap: 12px;
		align-items: center;
		min-width: 0;
		:global(canvas) {
			width: calc(72px * var(--k)) !important;
			height: calc(72px * var(--k)) !important;
		}
	}
	.nm {
		font-size: calc(24px * var(--k));
		line-height: 1.15;
		overflow-wrap: anywhere;
	}
	.sl {
		font-size: calc(16px * var(--k));
		font-weight: 500;
		line-height: 1.35;
	}
	.idea {
		font-size: calc(15px * var(--k));
		line-height: 1.4;
	}
	.sub {
		font-size: calc(13px * var(--k));
		line-height: 1.4;
		color: var(--text-2);
	}
	.hit {
		display: grid;
		align-content: center;
		justify-items: center;
		gap: 18px;
		--ink: #ef6f5c;
		--ink-size: calc(15px * var(--k));
	}
	.state {
		font-size: calc(17px * var(--k));
		text-align: center;
		line-height: 1.2;
		&.alive {
			color: var(--ok);
		}
		&.crippled {
			color: var(--warn);
		}
		&.dead {
			color: var(--bad);
		}
	}
	.ads {
		display: grid;
		grid-template-columns: calc(220px * var(--k)) minmax(0, 1.15fr) minmax(0, 1fr);
		gap: 10px;
	}
	img {
		display: block;
		width: 100%;
		image-rendering: pixelated;
		border: 2px solid var(--paper-ink);
	}
	.yt {
		grid-template-columns: calc(230px * var(--k)) minmax(0, 1fr);
		column-gap: 10px;
		h3 {
			grid-column: 1 / -1;
		}
		ol:only-of-type:nth-child(2) {
			grid-column: 1 / -1;
		}
	}
	ol {
		list-style: none;
		display: grid;
		align-content: start;
		gap: calc(4px * var(--k));
		font-size: calc(13px * var(--k));
		line-height: 1.35;
		li {
			display: flex;
			gap: 6px;
		}
		.n {
			flex: 0 0 16px;
			height: 16px;
			display: grid;
			place-items: center;
			background: var(--paper-ink);
			color: var(--paper);
			font-size: 12px;
		}
	}
	@media (max-width: 859px) {
		.duo,
		.duo.mid,
		.ads,
		.yt {
			grid-template-columns: minmax(0, 1fr);
		}
		.hit {
			padding: 10px 24px;
			gap: 14px;
		}
		.ig img {
			width: min(100%, 220px);
			justify-self: center;
		}
	}
</style>
