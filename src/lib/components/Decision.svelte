<script lang="ts">
	import { Live } from '$lib/live.svelte';
	import { EDIT_SLOTS, ELEMENT_TITLE, ROLE_NAME, type IdeaBundle, type Stamp } from '$lib/types';
	import { bare } from '$lib/quote';
	import Avatar from './Avatar.svelte';
	import Icon from './Icon.svelte';
	import Modal from './Modal.svelte';
	import PhoneMock from './PhoneMock.svelte';
	import PixelLogo from './PixelLogo.svelte';
	import Result from './Result.svelte';
	import StampScene from './StampScene.svelte';
	import ThreadsMock from './ThreadsMock.svelte';
	import Verdict from './Verdict.svelte';

	/**
	 * Вікна рішень гравця поверх офісу: три погодження, зведення перед клієнтом, вердикт клієнта, оплата, збій кроку.
	 * Вікно можна згорнути й подивитись на офіс — тоді над сценою кнопка «Твій хід».
	 * Вердикт клієнта зʼявляється, коли він договорив репліки над головою (live.talking).
	 */
	let { live, minimized = $bindable(false), waiting = $bindable(false), onDone, onStamp }: { live: Live; minimized?: boolean; waiting?: boolean; onDone: () => void; onStamp?: () => void } = $props();
	const run = $derived(live.run!);
	const key = $derived(Live.key(run));
	const phase = $derived(run.phase);

	// Нове рішення — нове вікно: розгортаємо, скидаємо правки.
	let lastKey = '';
	let editing = $state(false);
	let notes = $state<string[]>(Array(EDIT_SLOTS).fill(''));
	/** Які правки клієнта беремо: згорнув вікно подивитись на офіс — відмічене не губиться. */
	let picks = $state<number[]>([]);
	/** Сцену штампа вже бачили: згорнув і розгорнув вікно — одразу кінцевий стан. */
	let played = $state('');
	$effect(() => {
		if (key === lastKey) return;
		lastKey = key;
		minimized = false;
		editing = false;
		picks = [];
		notes = Array(EDIT_SLOTS).fill('');
	});

	const sent = $derived(live.sent === key);
	const kind = $derived.by(() => {
		if (run.replaying) return null;
		if (phase === 'stuck' || phase === 'failed') return 'stuck';
		if (phase === 'done') return run.result ? 'result' : null;
		if (!run.asking) return null;
		if (phase === 'pick_position') return 'pickpos';
		if (phase === 'pick_name') return 'pick';
		if (phase === 'pick_logo') return 'picklogo';
		if (phase === 'player_core' || phase === 'player_content') return 'review';
		if (run.brief.custom && (phase === 'client_core' || phase === 'client_content')) return 'self';
		if (phase === 'client_decision_core' || phase === 'client_decision_content') return 'verdict';
		return null;
	});
	const ready = $derived(!!kind && !sent && !(kind === 'verdict' && live.talking));
	const visible = $derived(ready && !minimized);
	$effect(() => {
		waiting = ready;
	});
	const fold = () => (minimized = true);

	const s = $derived(run.strategy);
	const e = $derived(run.elements);
	const isNew = (id: string) => (run.changed as string[]).includes(id);
	const hasNotes = $derived(notes.some((n) => n.trim()));

	/** Штамп стосується саме цього повернення від клієнта, а не давнішого кола. */
	const stamp = $derived.by((): Stamp | null => {
		const v = run.verdicts.at(-1);
		return phase === 'player_core' && run.stamp && v?.stage === 'core' && v.round === run.stamp.round ? run.stamp : null;
	});
	const taken = $derived.by(() => {
		const v = run.verdicts.at(-1);
		return v ? (v.picked?.map((i) => v.demands[i]) ?? v.demands) : [];
	});
	/** Рівень 2: що порадник дописав уже після вибору гравця. Без цього в роботі зʼявляється правка, якої ніхто не брав. */
	const tip = $derived.by(() => {
		const v = run.verdicts.at(-1);
		return v?.adviser && v.stage === (phase === 'player_core' ? 'core' : 'content') ? bare(v.adviser.line) : '';
	});
	const bundles = $derived.by((): IdeaBundle[] => (run.bundles?.length ? run.bundles : run.options.map((o) => ({ idea: e.idea?.text ?? '', how: '', ...o }))));
	const reviewTitle = $derived.by(() => {
		const core = phase === 'player_core';
		const after = run.verdicts.some((x) => x.stage === (core ? 'core' : 'content'));
		if (stamp) return run.brief.custom ? 'Після твоїх правок' : 'Після правок клієнта';
		return (after ? (run.brief.custom ? 'Після твоїх правок: ' : 'Після правок клієнта: ') : '') + (core ? (after ? 'бренд-платформа' : 'Бренд-платформа') : after ? 'реклама' : 'Реклама');
	});

	async function sendEdits() {
		if (await live.act({ action: 'edit', notes })) editing = false;
	}
	const pick = (index: number) => {
		onStamp?.();
		live.act({ action: 'pick', index });
	};
</script>

{#snippet more(who: string)}
	{#if live.error}<p class="err">{live.error}</p>{/if}
	{#if run.rerolls > 0}
		<button class="btn" disabled={live.busy} onclick={() => live.act({ action: 'more' })}><Icon name="reset" size={16} />Усе не те — ще три ({run.rerolls})</button>
	{:else}
		<span class="faint small">{who}. Обирай з цих трьох.</span>
	{/if}
{/snippet}

{#if visible}
	{#if kind === 'pickpos'}
		<Modal title="Погодження 1 з 3: позиціонування" size="wide" onClose={fold} closeLabel="Згорнути, подивитись офіс">
			<div class="opts3">
				{#each run.posOptions ?? [] as o, i}
					<button class="opt paper" disabled={live.busy} onclick={() => pick(i)}>
						<span class="op">{o.text}</span>
						<span class="ow">Роль: {o.role}<br />Ворог: {o.enemy}</span>
						{#if o.insight}<span class="ow"><b>Інсайт:</b> {o.insight}</span>{/if}
						{#if o.why}<span class="ow">{o.why}</span>{/if}
					</button>
				{/each}
			</div>
			{#snippet foot()}{@render more('Стратегиня видихлася')}{/snippet}
		</Modal>
	{:else if kind === 'pick'}
		<Modal title="Погодження 2 з 3: ідея, назва, слоган" size="wide" onClose={fold} closeLabel="Згорнути, подивитись офіс">
			<div class="opts3">
				{#each bundles as o, i}
					<button class="opt paper bundle" disabled={live.busy} onclick={() => pick(i)}>
						{#if o.idea}<span class="op">{o.idea}</span>{/if}
						{#if o.how}<span class="ow">{o.how}</span>{/if}
						<span class="on">{o.name}</span>
						<span class="os">«{o.slogan}»</span>
						{#if o.remarks?.strategist || o.remarks?.designer}
							<span class="remarks">
								{#each ['strategist', 'designer'] as const as who}
									{#if o.remarks[who]}<span class="rm"><Avatar {who} size={28} /><span><b>{ROLE_NAME[who]}:</b> {o.remarks[who]}</span></span>{/if}
								{/each}
							</span>
						{/if}
					</button>
				{/each}
			</div>
			{#snippet foot()}{@render more('Копірайтер видихся')}{/snippet}
		</Modal>
	{:else if kind === 'picklogo'}
		<Modal title="Погодження 3 з 3: знак" size="wide" onClose={fold} closeLabel="Згорнути, подивитись офіс">
			<p class="muted">{e.name?.text ?? ''} — «{e.slogan?.text ?? ''}»</p>
			<div class="opts3">
				{#each run.logoOptions ?? [] as o, i}
					<button class="opt paper logo-opt" disabled={live.busy} onclick={() => pick(i)}>
						<PixelLogo logo={o.logo} size={112} />
						<span class="ow">{o.concept}</span>
					</button>
				{/each}
			</div>
			{#snippet foot()}{@render more('Дизайнер видихся')}{/snippet}
		</Modal>
	{:else if kind === 'review'}
		<Modal title={reviewTitle} size={phase === 'player_content' && !editing ? 'full' : 'wide'} onClose={fold} closeLabel="Згорнути, подивитись офіс">
			{#if editing}
				<p class="muted">До трьох правок. Порожнє поле — не чіпаємо.</p>
				{#each notes as _, i}
					<textarea rows="2" maxlength="280" placeholder="Правка {i + 1}" bind:value={notes[i]}></textarea>
				{/each}
			{:else}
				{#if tip}<p class="tip">{tip}</p>{/if}
				{#if stamp}<StampScene {stamp} {taken} play={live.fresh && played !== key} onLand={onStamp} onEnd={() => (played = key)} />{:else}{@render summary(phase === 'player_core')}{/if}
			{/if}
			{#snippet foot()}
				{#if live.error}<p class="err">{live.error}</p>{/if}
				{#if editing}
					<button class="btn ghost" onclick={() => (editing = false)}><Icon name="back" size={16} />Назад</button>
					<button class="btn human" disabled={live.busy || !hasNotes} onclick={sendEdits}><Icon name="send" size={16} />Віддати правки</button>
				{:else}
					{#if run.editAvailable}
						<button class="btn human" disabled={live.busy} onclick={() => (editing = true)}><Icon name="edit" size={16} />Дати правки</button>
					{/if}
					<button class="btn primary" disabled={live.busy} onclick={() => live.act({ action: 'submit' })}><Icon name="send" size={16} />{run.brief.custom ? 'Глянути як клієнт' : 'Показати клієнту'}</button>
				{/if}
			{/snippet}
		</Modal>
	{:else if kind === 'self'}
		<Modal title={phase === 'client_core' ? 'Ти — клієнт: бренд-платформа' : 'Ти — клієнт: комунікація'} size={phase === 'client_core' ? 'wide' : 'full'} onClose={fold} closeLabel="Згорнути, подивитись офіс">
			{#snippet head()}<Avatar who="client" client={run.brief.client} size={40} />{/snippet}
			{@render summary(phase === 'client_core')}
			{#if run.clientRound <= 3}
				<div class="fields">
					{#each notes as _, i}
						<textarea rows="2" maxlength="280" placeholder="Що не так {i + 1}" bind:value={notes[i]}></textarea>
					{/each}
				</div>
			{/if}
			{#snippet foot()}
				{#if live.error}<p class="err">{live.error}</p>{/if}
				<span class="muted small grow">{run.clientRound <= 3 ? `Коло ${run.clientRound} з 3` : 'Три кола правок минуло. Тепер тільки «беру».'}</span>
				<!-- Написав правки — головна дія «повернути»; «беру» тоді питає, чи викинути написане. -->
				<button class="btn" class:primary={!hasNotes} disabled={live.busy} onclick={() => (!hasNotes || confirm('Ти вписав правки. Взяти роботу без них?')) && live.act({ action: 'continue' })}><Icon name="check" size={16} />{hasNotes ? 'Беру без правок' : 'Беру'}</button>
				{#if run.clientRound <= 3}<button class="btn human" disabled={live.busy || !hasNotes} onclick={() => live.act({ action: 'feedback', notes })}><Icon name="reset" size={16} />Повернути з правками</button>{/if}
			{/snippet}
		</Modal>
	{:else if kind === 'verdict'}
		<Verdict {live} bind:picks onClose={fold} />
	{:else if kind === 'stuck'}
		<Modal title="Крок не вдався" onClose={fold} closeLabel="Згорнути, подивитись офіс">
			<p>{run.stuck?.message ?? run.error ?? ''}</p>
			{#if live.error}<p class="err">{live.error}</p>{/if}
			{#snippet foot()}
				<button class="btn ghost" disabled={live.busy} onclick={() => live.act({ action: 'drop' })}><Icon name="x" size={16} />Кинути</button>
				{#if phase === 'stuck'}<button class="btn primary" disabled={live.busy} onclick={() => live.act({ action: 'again' })}><Icon name="reset" size={16} />Спробувати ще раз</button>{/if}
				<p class="faint small loss">Без втрат: бриф повернеться у вхідні.</p>
			{/snippet}
		</Modal>
	{:else if kind === 'result' && run.result}
		<Result {live} {onDone} />
	{/if}
{/if}

{#snippet summary(core: boolean)}
	<div class="grid" class:core class:ads={!core}>
		{#if core}
			<!-- Бренд-платформа на один екран: розбір | суть | айдентика. «Чому так» — в історії «Що було». -->
			{#if s}
				<section class="sum paper">
					<h3>Стратегія</h3>
					<dl class="tight">
						<dt>Проблема</dt><dd>{s.problem}</dd>
						<dt>Інсайт</dt><dd>{s.insight}</dd>
						<dt>Перевага</dt><dd>{s.advantage}</dd>
						<dt>Напрям</dt><dd>{s.direction}</dd>
					</dl>
				</section>
			{/if}
			<div class="col">
				{#if e.positioning}
					<section class="sum paper">
						<h3>Позиціонування</h3>
						<p class="big">{e.positioning.text}</p>
						<p class="small">{e.positioning.details.join(' · ')}</p>
					</section>
				{/if}
				{#if e.idea}
					<section class="sum paper">
						<h3>Креативна ідея</h3>
						<p class="big">{e.idea.text}</p>
						{#if e.idea.details[0]}<p class="small">{e.idea.details[0]}</p>{/if}
					</section>
				{/if}
			</div>
			<section class="sum paper ident">
				{#if e.logo?.logo}<PixelLogo logo={e.logo.logo} size={88} />{/if}
				<h3 class="bn">{e.name?.text ?? '—'}</h3>
				<p class="big">«{e.slogan?.text ?? '—'}»</p>
				{#if e.logo}<p class="why">Знак: {e.logo.text}</p>{/if}
			</section>
		{:else}
			{#if e.instagram}
				<section class="sum paper">
					<h3>{ELEMENT_TITLE.instagram} {#if isNew('instagram')}<span class="new">нове</span>{/if}</h3>
					<div class="phonewrap"><PhoneMock image={e.instagram.image} brand={e.name?.text ?? ''} caption={e.instagram.text} logo={e.logo?.logo} width={200} /></div>
				</section>
			{/if}
			{#if e.youtube}
				<section class="sum paper">
					<h3>Ролик: {e.youtube.text} {#if isNew('youtube')}<span class="new">нове</span>{/if}</h3>
					{#if e.youtube.image}<img src={e.youtube.image} alt="Розкадровка" class="shot" />{/if}
					<ol class="scenes">{#each e.youtube.details as d, i}<li><span class="n px">{i + 1}</span>{d}</li>{/each}</ol>
				</section>
			{/if}
			<div class="col">
				{#if e.threads}
					<section class="sum paper">
						<h3>{ELEMENT_TITLE.threads} {#if isNew('threads')}<span class="new">нове</span>{/if}</h3>
						<ThreadsMock posts={e.threads.details} brand={e.name?.text ?? ''} logo={e.logo?.logo} />
						<p class="why">Голос: {e.threads.text}</p>
					</section>
				{/if}
				{#if e.reels}
					<section class="sum paper">
						<h3>{ELEMENT_TITLE.reels} {#if isNew('reels')}<span class="new">нове</span>{/if}</h3>
						<ul>{#each e.reels.details as d}<li>{d}</li>{/each}</ul>
					</section>
				{/if}
			</div>
		{/if}
	</div>
{/snippet}

<style lang="scss">
	/* та сама картка, що бабл клієнта в офісі */
	.tip {
		padding: 6px 12px 7px;
		background: #fde6dc;
		border: 2px solid #a3392b;
		color: var(--paper-ink);
		font-size: 14px;
		line-height: 1.4;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
		gap: 10px;
		align-items: start;
		/* телефону вистачає своєї ширини: решта — ролику й Threads, щоб усе стало на один екран */
		&.ads {
			@media (min-width: 900px) {
				grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr);
				/* вигадані лічильники — перше, чим жертвуємо, щоб поля правок не поїхали під край */
				:global(.feed .meta) {
					display: none;
				}
			}
		}
		&.core {
			grid-template-columns: 1.1fr 1.3fr 0.9fr;
			@media (max-width: 900px) {
				grid-template-columns: 1fr;
			}
		}
	}
	.col {
		display: grid;
		gap: 10px;
	}
	.bn {
		font-size: 20px !important;
	}
	.new {
		font-size: 11px;
		padding: 0 5px;
		background: var(--human);
		color: var(--human-ink);
		vertical-align: 2px;
		font-family: var(--pixel);
	}
	.shot {
		max-width: 100%;
		@media (min-width: 900px) {
			width: auto !important;
			height: 190px;
		}
	}
	.phonewrap {
		display: grid;
		justify-items: center;
	}
	.scenes {
		list-style: none;
		display: grid;
		gap: 3px;
		font-size: 14px;
		li {
			display: flex;
			gap: 6px;
		}
		.n {
			flex: 0 0 18px;
			height: 18px;
			display: grid;
			place-items: center;
			background: #3a2414;
			color: var(--paper);
			font-size: 12px;
		}
	}
	.opt {
		display: grid;
		gap: 2px;
		text-align: left;
		padding: 12px 14px;
		transition: filter var(--t);
		&:hover:not(:disabled) {
			filter: brightness(1.05);
			border-image: var(--frame-gold) 3 / 3px stretch;
		}
	}
	.opts3 {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 10px;
		align-items: stretch;
		@media (max-width: 760px) {
			grid-template-columns: 1fr;
		}
	}
	.op {
		font-size: 16px;
		font-weight: 500;
		line-height: 1.4;
	}
	.logo-opt {
		justify-items: center;
		text-align: center;
		gap: 8px;
	}
	.bundle {
		gap: 6px;
		align-content: start;
	}
	.remarks {
		display: grid;
		gap: 6px;
		margin-top: 4px;
		padding-top: 8px;
		border-top: 2px dashed #d8c096;
	}
	.rm {
		display: flex;
		gap: 8px;
		align-items: center;
		font-size: 13px;
		line-height: 1.35;
		b {
			font-weight: 600;
		}
	}
	.on {
		font-family: var(--pixel);
		font-size: 20px;
		font-weight: 600;
	}
	.os {
		font-size: 15px;
	}
	.ow {
		font-size: 13px;
		line-height: 1.4;
		color: var(--text-2);
	}
	.sum {
		padding: 10px 12px;
		display: grid;
		gap: 6px;
		h3 {
			font-size: 15px;
		}
		img {
			width: 100%;
			display: block;
			image-rendering: pixelated;
			border: 2px solid #3a2414;
		}
		ul {
			list-style: none;
			display: grid;
			gap: 3px;
			font-size: 14px;
			li::before {
				content: '— ';
			}
		}
	}
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 4px 10px;
		font-size: 14px;
		dt {
			font-family: var(--pixel);
			color: #94785a;
		}
	}
	.big {
		font-size: 16px;
		font-weight: 500;
	}
	.tight {
		font-size: 13.5px;
		line-height: 1.35;
	}
	.small {
		font-size: 13px;
	}
	.why {
		font-size: 13px;
		color: #6d5236;
	}
	textarea {
		font-size: 15px;
	}
	.fields {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 10px;
		@media (max-width: 760px) {
			grid-template-columns: 1fr;
		}
		/* низьке вікно: поля для зауважень завжди на місці, під ними гортається робота */
		@media (min-width: 860px) {
			position: sticky;
			bottom: 0;
			padding-top: 6px;
			background: var(--surface-1);
		}
	}
	.grow {
		margin-right: auto;
	}
	.err {
		flex: 1 1 100%;
		color: var(--bad);
		font-size: 14px;
	}
	.loss {
		flex: 1 1 100%;
		text-align: right;
	}
</style>
