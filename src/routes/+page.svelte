<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';
	import { Live } from '$lib/live.svelte';
	import type { Sky, Thing } from '$lib/scene/office';
	import { vibeOf } from '$lib/picks';
	import { sound } from '$lib/sound';
	import { closeTop } from '$lib/windows';
	import { DEADLINE_DAY, GRADE_NAME, REST, REST_SOFA, ROLES, ROLE_NAME, START_MONEY, VIBE_NAME, tierOf, type Burnout, type Role } from '$lib/types';
	import Decision from '$lib/components/Decision.svelte';
	import Email from '$lib/components/Email.svelte';
	import Modal from '$lib/components/Modal.svelte';
	import Tour from '$lib/components/Tour.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import Inbox from '$lib/components/Inbox.svelte';
	import Menu from '$lib/components/Menu.svelte';
	import Num from '$lib/components/Num.svelte';
	import Popover from '$lib/components/Popover.svelte';
	import Portfolio from '$lib/components/Portfolio.svelte';
	import Scene from '$lib/components/Scene.svelte';
	import Team from '$lib/components/Team.svelte';
	import Thoughts from '$lib/components/Thoughts.svelte';
	import Work from '$lib/components/Work.svelte';

	let { data } = $props();
	const live = new Live(untrack(() => data));
	type Tab = 'inbox' | 'work' | 'team';
	let tab = $state<Tab>(live.game?.activeRun ? 'work' : 'inbox');
	let side = $state<HTMLElement>();
	let content = $state<HTMLElement>();
	// Нова вкладка — згори: інакше повідомлення над списком лишилось би за краєм. На десктопі гортається side, на телефоні content.
	$effect(() => {
		void tab;
		side?.scrollTo(0, 0);
		content?.scrollTo(0, 0);
	});
	let screen = $state<'title' | 'game'>('title');
	let menu = $state(false);
	/**
	 * Час у грі: ігровий годинник із сервера (бриф просуває його кроками, нова гра й новий день — 9:00).
	 * Небо в вікні плавно доганяє годинник. ?h= у адресі фіксує годину для перевірок, вихідний перемотує сам.
	 */
	let fixedHour = $state<number | null>(null);
	let override = $state<number | null>(null);
	let shown = $state(9);
	const target = $derived(fixedHour ?? override ?? (live.run ? live.run.clock : live.game?.clock ?? 9));
	const hour = $derived(((shown % 24) + 24) % 24);
	let mail = $state<'investor' | null>(null);
	let tour = $state(false);
	let briefOpen = $state(false);
	let investorSeen = $state(false);
	/** Кава: момент, коли зварили; колба наповнюється 3 с, потім потроху пустіє за 3 хв. */
	let brewedAt = $state(0);
	let now = $state(Date.now());
	const coffee = $derived.by(() => {
		if (!brewedAt) return 0;
		const t = (now - brewedAt) / 1000;
		return t < 3 ? Math.max(0.05, t / 3) : t < 180 ? 1 - ((t - 3) / 177) * 0.85 : 0;
	});
	let sky = $state<Sky>('clear');
	let wide = $state(true);
	let away = $state(false);
	let open = $state<Role | 'client' | null>(null);
	let pop = $state<{ what: Role | 'client' | Exclude<Thing, 'cat'>; x: number; y: number } | null>(null);
	let sceneEl = $state<HTMLDivElement>();
	let minimized = $state(false);
	let waiting = $state(false);
	/**
	 * Телефон: офіс — фон на весь екран, інтерфейс — шторка знизу над вкладками.
	 * min — тільки рядок статусу, mid — пів екрана, max — майже весь.
	 */
	let sheet = $state<'min' | 'mid' | 'max'>('mid');
	let sheetH = $state(0);
	let topH = $state(56);
	function pickTab(t: Tab) {
		if (!wide && tab === t && sheet !== 'min') sheet = 'min';
		else {
			tab = t;
			if (sheet === 'min') sheet = 'mid';
		}
	}
	let grab: { y: number; t: number } | null = null;
	function grabDown(e: PointerEvent) {
		grab = { y: e.clientY, t: Date.now() };
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}
	function grabUp(e: PointerEvent) {
		if (!grab) return;
		const dy = e.clientY - grab.y;
		grab = null;
		const order = ['min', 'mid', 'max'] as const;
		const i = order.indexOf(sheet);
		if (Math.abs(dy) < 8) sheet = sheet === 'min' ? 'mid' : 'min';
		else if (dy < 0) sheet = order[Math.min(2, i + 1)];
		else sheet = order[Math.max(0, i - 1)];
	}

	const g = $derived(live.game!);
	const run = $derived(live.run);
	const active = $derived(!!run && run.phase !== 'done' && run.phase !== 'failed');
	// Програна гра не продовжується: з меню — лише нова.
	/** Гроші на API закінчуються: менше ніж на два брифи (Claude ≈ $0.3, Gemini ≈ $0.28 за бриф). */
	const apiLow = $derived(g.ledger.claude.usd - g.ledger.claude.spent < 0.6 || g.ledger.gemini.usd - g.ledger.gemini.spent < 0.6);
	const canContinue = $derived(!g.bankrupt && (!!g.activeRun || g.day > 1 || g.history.length > 0));
	/**
	 * Якою клієнт побачить команду: під час брифу — живі числа людей, між брифами — зі стану гри.
	 * Поки він говорить і чекає рішення — такою, якою вже побачив: слова, число правок і плашка мають збігатися.
	 */
	const vibe = $derived.by(() => {
		if (active && run?.phase.startsWith('client_decision')) {
			const seen = run.verdicts.at(-1)?.vibe;
			if (seen) return seen;
		}
		if (!active || !run) return vibeOf(g.morale, g.burnout);
		const of = (k: 'morale' | 'burnout') => Object.fromEntries(ROLES.map((r) => [r, run.agents[r][k]])) as unknown as Burnout;
		return vibeOf(of('morale'), of('burnout'));
	});
	const VIBE_HINT = 'Бадьорій команді клієнт поступається, сонній ні';
	const VIBE_ICON = { fresh: 'smile', normal: 'meh', tired: 'zzz' } as const;
	/** Скільки лишилось до перевірки інвестора; пройшли або програли — плашки нема. */
	const daysLeft = $derived(!g.investorOk && !g.over ? DEADLINE_DAY - g.day : 0);

	/** Перемотати ігровий час на годину h (для анімації вихідного). */
	function setHour(h: number | null) {
		override = h;
		if (h !== null) shown = h;
	}
	const hhmm = $derived(`${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 4) * 15).padStart(2, '0')}`);

	/** Плавно перевести світло до години to (можна за північ: 33 — це 9:00 наступного дня). */
	function fadeHour(to: number, ms: number) {
		const from = shown;
		override = to;
		return new Promise<void>((done) => {
			const t0 = performance.now();
			const step = (t: number) => {
				const k = Math.min(1, Math.max(0, (t - t0) / ms));
				shown = from + (to - from) * k;
				if (k < 1) requestAnimationFrame(step);
				else done();
			};
			requestAnimationFrame(step);
		});
	}

	/** Вихідний: усі виходять у двері, за вікном вечір і ніч, повертаються зранку — інше світло. */
	async function dayOff() {
		away = true;
		sound.play('door');
		live.say('Команда пішла на вихідний');
		// від найдальшого столу до порога й за двері ~3,7 с: ніч настає, коли останній уже вийшов
		await new Promise((r) => setTimeout(r, 3800));
		await fadeHour(22.5, 1000);
		const ok = await live.gameAction({ action: 'rest' });
		if (ok) live.say('Офіс порожній. Ніч…');
		await new Promise((r) => setTimeout(r, 1200));
		await fadeHour(33, 1400);
		setHour(null);
		shown = 9;
		await new Promise((r) => setTimeout(r, 300));
		away = false;
		const r = g.upgrades?.includes('sofa') ? REST_SOFA : REST;
		if (ok) live.say(`Ранок. Стрес −${r.stress}, мораль +${r.morale}, здоровʼя +${r.hp}`);
	}

	const onCalm = (on: boolean) => void live.gameAction({ action: 'calm', on });

	function onBrew() {
		brewedAt = Date.now();
		sound.play('coffee');
	}

	/** Клік по офісу: кота просто гладимо, решта відкриває поп-ап біля місця кліку. */
	async function onPick(what: Role | 'client' | Thing, x: number, y: number) {
		if (what !== 'cat') pop = { what, x, y };
		else if (live.busy) return;
		else if (await live.gameAction({ action: 'perk', kind: 'cat' })) sound.play('meow');
		else if (live.error) {
			live.say(live.error);
			live.error = null;
		}
	}

	/* Звуки — зі зміни стану, а не з кнопок: так вони збігаються з тим, що видно. */
	const alert = $derived(run?.event?.kind === 'alert');
	const playing = $derived(screen === 'game' && !menu);
	$effect(() => {
		sound.typing(playing && active && !run!.paused && !run!.replaying && !alert && ROLES.some((r) => run!.agents[r].status === 'thinking'));
	});
	$effect(() => {
		sound.hush(menu || !!run?.paused || alert);
	});
	let was: { id: string; client: boolean; done: boolean } | null = null;
	$effect(() => {
		const cur = run ? { id: run.id, client: run.clientInOffice, done: run.phase === 'done' } : null;
		const prev = was;
		const paid = run?.result?.paid ?? 0;
		const quiet = !!run?.replaying;
		was = quiet ? null : cur;
		if (!prev || !cur || quiet || prev.id !== cur.id) return;
		if (cur.client !== prev.client) sound.play('door');
		if (cur.client && !prev.client) sound.play('client');
		if (cur.done && !prev.done && paid > 0) sound.play('cash');
	});

	function openMenu() {
		menu = true;
		if (active) live.pause(true);
	}
	function closeMenu() {
		sound.unlock();
		menu = false;
		screen = 'game';
		// Хоч би як закрили меню (і навіть якщо пауза лишилась із минулого разу) — бриф іде далі.
		live.pause(false);
	}
	async function newGame() {
		sound.unlock();
		await live.gameAction({ action: 'reset' });
		menu = false;
		screen = 'game';
		tab = 'inbox';
		override = null;
		shown = 9;
		investorSeen = false;
		mail = 'investor';
	}

	/** Лист інвестора прочитано — далі мануал. */
	function closeMail() {
		mail = null;
		tour = true;
	}

	function onKey(e: KeyboardEvent) {
		if (e.key !== 'Escape' || screen === 'title' || tour) return;
		if (menu) closeMenu();
		else if (mail) closeMail();
		else if (pop) pop = null;
		else if (!closeTop()) openMenu();
	}

	// Коли береш бриф — одразу показуємо роботу.
	$effect(() => {
		if (live.run && live.run.phase !== 'done' && tab === 'inbox') tab = 'work';
	});

	let clock: ReturnType<typeof setInterval>;
	onMount(() => {
		const q = new URLSearchParams(location.search);
		const fh = q.get('h');
		if (fh !== null) fixedHour = shown = Number(fh);
		else shown = target;
		// небо плавно доганяє ігровий годинник; новий ранок — без «прокрутки назад» через ніч
		clock = setInterval(() => {
			const t = target;
			if (t < shown - 1) shown = t;
			else if (Math.abs(t - shown) > 0.01) shown += Math.sign(t - shown) * Math.min(Math.abs(t - shown), 0.08);
		}, 100);
		const beat = setInterval(() => (now = Date.now()), 1000);
		addEventListener('beforeunload', () => clearInterval(beat));
		if (q.has('play')) screen = 'game';
		fetch(`/api/weather${q.get('w') ? `?w=${q.get('w')}` : ''}`).then((r) => r.json()).then((j) => (sky = j.sky)).catch(() => {});
		// iOS не стискає сторінку під клавіатуру: вікна рахують висоту від видимої частини екрана.
		const vv = window.visualViewport;
		const syncVV = () => {
			if (!vv) return;
			document.documentElement.style.setProperty('--vv-h', `${Math.round(vv.height)}px`);
			document.documentElement.style.setProperty('--vv-top', `${Math.round(vv.offsetTop)}px`);
		};
		vv?.addEventListener('resize', syncVV);
		vv?.addEventListener('scroll', syncVV);
		syncVV();
		const mq = matchMedia('(min-width: 860px)');
		wide = mq.matches;
		mq.addEventListener('change', (e) => (wide = e.matches));
	});
	onDestroy(() => {
		clearInterval(clock);
		live.close();
		sound.dispose();
	});

	const tabs: { id: Tab; label: string; icon: 'inbox' | 'work' | 'team' }[] = [
		{ id: 'inbox', label: 'Брифи', icon: 'inbox' },
		{ id: 'work', label: 'Робота', icon: 'work' },
		{ id: 'team', label: 'Команда', icon: 'team' }
	];
</script>

<svelte:window onkeydown={onKey} />
<svelte:head><title>8bitagency — гра про агенцію</title></svelte:head>

{#if screen === 'title'}
	<Menu mode="title" calm={!!g.calm} {onCalm} {canContinue} onContinue={closeMenu} onNew={newGame} onTitle={() => {}} onTour={canContinue ? () => { closeMenu(); tour = true; } : undefined} />
{:else if menu}
	<Menu mode="pause" calm={!!g.calm} {onCalm} canContinue onContinue={closeMenu} onNew={newGame} onTitle={() => { menu = false; screen = 'title'; }} onTour={() => { closeMenu(); tour = true; }} />
{/if}

<div class="app">
	<header class="top" bind:clientHeight={topH}>
		<button class="brand" onclick={openMenu} title="Меню (Esc)">8bitagency</button>
		{#if live.demo}<span class="demo" title="Без ключа Claude відповідає підставна модель">демо</span>{/if}
		<div class="hud">
			<span class="kpi" title="День і час у грі"><span class="faint dw">день</span> <span class="num">{g.day}</span> <span class="num faint">{hhmm}</span></span>
			<button class="kpi vibe px {vibe}" title={VIBE_HINT} onclick={() => live.say(VIBE_HINT)}><Icon name={VIBE_ICON[vibe]} size={16} />{VIBE_NAME[vibe]}</button>
			{#if daysLeft > 0}<span class="kpi goal"><span class="faint gw">Інвестор</span><span class="gi"><Icon name="target" size={14} /></span> <span class="num">&gt; {START_MONEY.toLocaleString('uk-UA')} ₴ · {daysLeft === 1 ? 'завтра' : `ще ${daysLeft} дн.`}</span></span>{/if}
			<i class="br" aria-hidden="true"></i>
			<span class="kpi" title="Гроші" data-tour="money"><Icon name="coin" size={16} /><Num value={g.money} width={6} suffix=" ₴" /></span>
			<span class="kpi" title="Репутація; рівень агенції"><Icon name="star" size={16} /><Num value={g.reputation} width={3} /><span class="faint lvl">рів. {tierOf(g.reputation)}</span></span>
			<span class="kpi bal" class:low={apiLow} title={apiLow ? 'Поповнити рахунок API' : 'Орієнтовний залишок на рахунках API'}><span class="faint">Claude</span> <span class="num">${Math.max(0, g.ledger.claude.usd - g.ledger.claude.spent).toFixed(2)}</span> <span class="faint">Gemini</span> <span class="num">${Math.max(0, g.ledger.gemini.usd - g.ledger.gemini.spent).toFixed(2)}</span></span>
		</div>
		<button class="btn ghost sm menu-btn" onclick={openMenu} aria-label="Меню"><Icon name="menu" size={18} /></button>
	</header>

	<main class="main" style:--top-real="{topH}px">
		<div class="scene" bind:this={sceneEl} data-tour="scene" style:--reserve="{wide ? 0 : sheetH + 12}px">
			<Scene run={live.run} {hour} {sky} {away} {coffee} bubbles={!run?.replaying} reserve={wide ? 0 : sheetH + 12} fill={!wide} frozen={menu || screen === 'title' || !!mail || tour} {vibe} onArrive={(on) => (live.arrived = on)} upgrades={g.upgrades ?? []} event={run?.event ?? null} sick={g.sick ?? []} petted={g.perks.day === g.day && !!g.perks.cat} {onPick} onCamera={() => (pop = null)} />
			<div class="tools" data-tour="scene-tools">
				{#if run?.paused && !menu}
						<button class="btn sm primary" onclick={() => live.pause(false)}><Icon name="play" size={14} />Продовжити</button>
					{:else}
						<button class="btn sm" onclick={openMenu} title="Пауза й меню (Esc)"><Icon name="pause" size={14} />Пауза</button>
					{/if}
				{#if run}<button class="btn sm" onclick={() => (briefOpen = true)}><Icon name="inbox" size={14} />Бриф</button>{/if}
			</div>
			{#if run?.paused && !menu}<div class="paused px">Пауза</div>{/if}
			{#if run?.event?.kind === 'blackout' && !run.replaying && !(waiting && minimized && !wide)}<div class="event paper px">{run.event.generator ? 'Світла нема. Генератор працює.' : 'Світла нема. Працюємо повільніше.'}</div>{/if}
			{#if live.toast}<div class="toast px rise">{live.toast}</div>{/if}
			{#if waiting && minimized}<button class="btn human yourturn" onclick={() => (minimized = false)}><Icon name="play" size={16} />Твій хід</button>{/if}
			{#if pop && sceneEl}
				<Popover {live} what={pop.what} x={pop.x} y={pop.y} w={sceneEl.clientWidth} h={sceneEl.clientHeight - (wide ? 0 : sheetH + 12)} onClose={() => (pop = null)} onThoughts={(w) => { pop = null; open = w; }} onRest={dayOff} {onBrew} />
			{/if}
		</div>
		<aside class="side" bind:this={side} class:min={sheet === 'min'} class:max={sheet === 'max'} bind:clientHeight={sheetH}>
			{#if !wide}
				<button class="grab" onpointerdown={grabDown} onpointerup={grabUp} aria-label={sheet === 'min' ? 'Розгорнути' : 'Згорнути, подивитись офіс'}>
					<i class="handle"></i>
					<span class="status">{live.view && live.view.phase !== 'done' && !alert ? live.view.status : sheet === 'min' ? tabs.find((t) => t.id === tab)?.label : 'Офіс можна тягнути пальцем'}</span>
					<Icon name={sheet === 'min' ? 'up' : 'down'} size={14} />
				</button>
			{/if}
			{#if wide}
				<nav class="tabs-top">
					{#each tabs as t}
						<button class:on={tab === t.id} data-tour="tab-{t.id}" onclick={() => (tab = t.id)}><Icon name={t.icon} size={16} />{t.label}</button>
					{/each}
				</nav>
			{/if}
			<div class="content" bind:this={content}>

				{#if tab === 'inbox'}
					<Inbox {live} />
				{:else if tab === 'work'}
					{#if live.run}
						<Work {live} waiting={waiting && minimized} onOpen={() => (minimized = false)} />
					{:else}
						<p class="muted">Зараз команда без брифу. Візьми щось у вхідних.</p>
						<button class="btn primary" onclick={() => (tab = 'inbox')}>До брифів</button>
					{/if}
					<Portfolio items={g.history} />
				{:else}
					<Team {live} onRest={dayOff} onOpen={(r) => (open = r)} />
				{/if}
				{#if live.error && tab !== 'work'}<p class="err">{live.error}</p>{/if}
			</div>
		</aside>
	</main>

	{#if live.run && screen === 'game'}
		<Decision {live} bind:minimized bind:waiting onStamp={() => sound.play('stamp')} onDone={() => { live.run = null; tab = 'inbox'; }} />
	{/if}
	{#if open}<Thoughts who={open} run={live.view} onClose={() => (open = null)} />{/if}

	{#if briefOpen && live.run}
		<Modal title={live.run.brief.custom ? 'Твій бриф' : `Бриф: ${live.run.brief.client.name}`} onClose={() => (briefOpen = false)}>
			<p class="muted">{live.run.brief.client.business}</p>
			<p class="paper briefbox">«{live.run.brief.text}»</p>
			<p class="faint small">Чек {live.run.brief.fee.toLocaleString('uk-UA')} ₴ · передплата {live.run.brief.prepay.toLocaleString('uk-UA')} ₴ уже на рахунку · решта — коли клієнт прийме все</p>
		</Modal>
	{/if}

	{#if screen === 'game' && !menu}
		{#if g.bankrupt}
			<!-- Програш: лист із суду, далі — головне меню. -->
			<Email from="sud_777@gmail.com" to="director@creative.agnc" subject={g.over === 'investor' ? 'Повістка. Справа №777/8bit' : 'Повістка. Справа №777/0₴'} body={g.over === 'investor'
				? ['Шановний Василю.', 'Повідомляємо, що завтра о 9:00 відбудеться засідання за позовом інвестора щодо повернення 12 000 ₴.', 'Явка обовʼязкова. Портфоліо як доказ платоспроможності суд не приймає.']
				: ['Шановний Василю.', 'Повідомляємо, що завтра о 9:00 відбудеться засідання за позовом орендодавця і команди щодо несплати оренди й зарплат.', 'Явка обовʼязкова. Піцу із собою не брати.']} ps="Секретар суду. Відповідати на цей лист не треба.">
				<button class="btn primary" onclick={() => { screen = 'title'; }}>Закрити</button>
			</Email>
		{:else if mail === 'investor'}
			<Email from="investor_shef777@gmail.com" to="director@creative.agnc" subject="В тебе тиждень, Васю" body={[
				'Васю, добрий день.',
				`Перекинув на рахунок агенції ${START_MONEY.toLocaleString('uk-UA')} ₴. Це останній внесок. Я дуже, дуже спокійний, просто пишу без емоцій.`,
				'У тебе тиждень. Якщо за сім днів агенція не вийде в плюс — побачимось у суді. Без образ, це бізнес.',
				'Брифи бери будь-які, хоч від шаурми. Команду не спали — вони мені ще потрібні живими. Удачі!'
			]} ps="Останній раз виручаю. Справді останній.">
				<button class="btn primary" onclick={closeMail}><Icon name="x" size={14} />Закрити</button>
			</Email>
		{:else if g.ask && !live.run?.phase?.startsWith('client')}
			{@const r = g.ask}
			<Email from="{ROLE_NAME[r].toLowerCase()}@creative.agnc" to="director@creative.agnc" subject="Розмова про зарплату" body={[
				`Привіт. Я тут ${r === 'strategist' ? 'подумала і порахувала' : 'подумав і порахував'}: п’ять проєктів, клієнти задоволені, ніхто не помер.`,
				`Я вважаю, я тепер ${GRADE_NAME.middle}. Хочу зарплату ×2.`,
				'Можна не відповідати одразу. Але бажано одразу.'
			]} ps="Це не ультиматум. Але трошки ультиматум.">
				<button class="btn danger" onclick={() => live.gameAction({ action: 'answer', yes: false })}>Ні</button>
				<button class="btn primary" onclick={() => live.gameAction({ action: 'answer', yes: true })}>Ок, ×2</button>
			</Email>
		{:else if g.investorOk && g.day === DEADLINE_DAY && !investorSeen}
			<Email from="investor_shef777@gmail.com" to="director@creative.agnc" subject="Ну добре" body={['Бачу плюс. Не очікував, чесно.', 'Суд скасовується. Працюй далі, але звіти щопонеділка.']}>
				<button class="btn primary" onclick={() => (investorSeen = true)}>Закрити</button>
			</Email>
		{/if}
		{#if tour}<Tour onTab={(t) => { tab = t; if (sheet === 'min') sheet = 'mid'; }} onDone={() => { tour = false; tab = 'inbox'; }} />{/if}
	{/if}

	{#if !wide}
		<nav class="tabs-bottom">
			{#each tabs as t}
				<button class:on={tab === t.id && sheet !== 'min'} data-tour="tab-{t.id}" onclick={() => pickTab(t.id)}><Icon name={t.icon} size={20} /><span>{t.label}</span></button>
			{/each}
		</nav>
	{/if}
</div>

<style lang="scss">
	.app {
		min-height: 100dvh;
		display: flex;
		flex-direction: column;
		padding-left: env(safe-area-inset-left);
		padding-right: env(safe-area-inset-right);
	}
	.top {
		height: var(--top-h);
		padding: env(safe-area-inset-top) 16px 0;
		display: flex;
		align-items: center;
		gap: 12px;
		border-bottom: 3px solid #0c0d10;
		background: var(--surface-1);
		position: sticky;
		top: 0;
		z-index: 5;
	}
	.brand {
		font-family: var(--title);
		font-size: 14px;
		color: var(--human);
	}
	.lvl {
		font-family: var(--pixel);
		font-size: 12px;
	}
	.menu-btn {
		flex: 0 0 auto;
		padding: 0 8px 2px;
	}
	.paused {
		position: absolute;
		left: 50%;
		top: calc((100% - var(--reserve, 0px)) / 2);
		transform: translate(-50%, -50%);
		font-size: 28px;
		color: var(--human);
		pointer-events: none;
		background: rgba(12, 13, 16, 0.7);
		padding: 4px 16px 6px;
	}
	.toast {
		position: absolute;
		/* посередині без transform: його займає анімація появи */
		left: 12px;
		right: 12px;
		width: fit-content;
		margin-inline: auto;
		bottom: calc(var(--reserve, 0px) + 12px);
		padding: 6px 12px 7px;
		background: var(--paper);
		color: var(--paper-ink);
		border: 2px solid #3a2414;
		font-size: 14px;
		text-align: center;
		text-wrap: balance;
		z-index: 4;
	}
	.event {
		position: absolute;
		left: 50%;
		top: 56px;
		transform: translateX(-50%);
		width: max-content;
		max-width: calc(100% - 24px);
		padding: 4px 12px 6px;
		font-size: 15px;
		text-align: center;
		z-index: 4;
		/* телефон: у рядку з кнопками, щоб не забирати місце над головами в реплік */
		@media (max-width: 859px) {
			left: auto;
			right: 8px;
			top: 8px;
			transform: none;
			max-width: calc(100% - 200px);
			padding: 2px 8px 4px;
			font-size: 13px;
			line-height: 1.2;
		}
	}
	.tools {
		position: absolute;
		left: 10px;
		top: 10px;
		display: flex;
		gap: 6px;
		z-index: 5;
	}
	.briefbox {
		padding: 10px 12px;
		font-size: 15px;
	}
	.small {
		font-size: 12.5px;
	}
	.yourturn {
		position: absolute;
		right: 12px;
		top: 12px;
		z-index: 5;
	}
	.demo {
		font-family: var(--pixel);
		font-size: 12px;
		color: var(--human);
		border: 2px solid var(--human);
		padding: 0 6px;
	}
	.hud {
		margin-left: auto;
		display: flex;
		gap: 14px;
		font-size: 13px;
	}
	.kpi {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		color: var(--text-2);
		white-space: nowrap;
	}
	/* перенос рядка в шапці: лише на вузьких екранах */
	.br,
	.gi {
		display: none;
	}
	.vibe {
		padding: 1px 8px 2px 6px;
		border: 2px solid var(--line);
		font-size: 14px;
		&.fresh {
			color: var(--accent);
			border-color: var(--accent);
		}
		&.tired {
			color: var(--stress);
			border-color: var(--stress);
		}
	}
	.main {
		flex: 1;
		display: grid;
		grid-template-rows: auto auto 1fr;
	}

	.bal {
		gap: 4px;
		cursor: help;
		&.low,
		&.low :global(*) {
			color: var(--bad);
		}
	}
	@media (max-width: 640px) {
		.bal {
			display: none;
		}
	}
	.scene {
		position: relative;
		height: min(calc((100vw - 32px) * 270 / 358), 46dvh);
		min-height: 220px;
		margin: 12px 16px 0;
		border: 3px solid transparent;
		border-image: var(--frame) 3 / 3px stretch;
		overflow: hidden;
	}
	/* Телефон: офіс на весь екран під шапкою, інтерфейс — шторка над вкладками. */
	.app {
		height: 100dvh;
		overflow: hidden;
	}
	.main {
		position: relative;
		min-height: 0;
	}
	.scene {
		position: fixed;
		left: 0;
		right: 0;
		top: var(--top-real, var(--top-h));
		bottom: calc(var(--tabs-h) + env(safe-area-inset-bottom));
		height: auto;
		min-height: 0;
		margin: 0;
		border: 0;
	}
	.side {
		position: fixed;
		left: 8px;
		right: 8px;
		bottom: calc(var(--tabs-h) + env(safe-area-inset-bottom) + 8px);
		z-index: 6;
		height: 42dvh;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: auto 1fr;
		background: color-mix(in srgb, var(--bg) 96%, transparent);
		border: 3px solid transparent;
		border-image: var(--frame) 3 / 3px stretch;
		transition: height 180ms var(--ease);
		&.min {
			height: auto;
			.content {
				display: none;
			}
		}
		&.max {
			height: calc(100dvh - var(--top-real, var(--top-h)) - var(--tabs-h) - env(safe-area-inset-bottom) - 24px);
		}
		.content {
			overflow: auto;
			min-height: 0;
			padding: 4px 12px 16px;
			overscroll-behavior: contain;
		}
	}
	.grab {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 12px 8px;
		min-height: 40px;
		color: var(--text-2);
		font-size: 13px;
		touch-action: none;
		position: relative;
		text-align: left;
		.handle {
			position: absolute;
			left: 50%;
			top: 3px;
			width: 36px;
			height: 3px;
			transform: translateX(-50%);
			background: var(--line-hi);
		}
		.status {
			flex: 1;
			min-width: 0;
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
			padding-top: 4px;
		}
	}
	/* клавіатура відкрита — вкладки знизу не налазять на поле вводу */
	.app:global(:has(input:focus, textarea:focus)) .tabs-bottom {
		display: none;
	}
	.content {
		display: grid;
		/* довгий рядок у картці не розсуває шторку ширше за екран */
		grid-template-columns: minmax(0, 1fr);
		gap: 12px;
	}
	.tabs-bottom {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		height: calc(var(--tabs-h) + env(safe-area-inset-bottom));
		padding-bottom: env(safe-area-inset-bottom);
		background: var(--surface-1);
		border-top: 3px solid #0c0d10;
		z-index: 5;
		button {
			display: grid;
			justify-items: center;
			align-content: center;
			gap: 2px;
			font-size: 11px;
			color: var(--text-3);
			transition: color var(--t) var(--ease);
			&.on {
				color: var(--accent);
			}
		}
	}
	.tabs-top {
		display: flex;
		gap: 4px;
		margin-bottom: 8px;
		position: sticky;
		/* закриваємо й відступ над вкладками, щоб під ними не просвічувала стрічка */
		top: -16px;
		margin-top: -16px;
		padding: 16px 0 6px;
		z-index: 4;
		background: var(--bg);
		button {
			display: inline-flex;
			gap: 6px;
			align-items: center;
			padding: 6px 12px;
			border: 2px solid var(--line);
			background: #17191e;
			color: var(--text-2);
			font-family: var(--pixel);
			font-size: 15px;
			transition: all var(--t) var(--ease);
			&:hover {
				border-color: var(--line-hi);
			}
			&.on {
				border-color: var(--accent);
				color: var(--accent);
			}
		}
	}
	.err {
		color: var(--bad);
		font-size: 14px;
	}

	@media (max-width: 1060px) {
		.hud {
			flex: 1;
			flex-wrap: wrap;
			justify-content: flex-end;
			gap: 0 12px;
			line-height: 1.45;
		}
		.br {
			display: block;
			flex-basis: 100%;
			order: 1;
		}
		.vibe,
		.goal {
			order: 2;
		}
		.vibe {
			padding: 0 6px 1px 4px;
			font-size: 13px;
			line-height: 1.3;
		}
	}
	@media (max-width: 420px) {
		.gw {
			display: none;
		}
		.gi {
			display: inline-flex;
		}
		.top {
			gap: 8px;
			padding-left: 12px;
			padding-right: 12px;
		}
		.hud {
			gap: 0 6px;
			font-size: 12px;
		}
		.vibe {
			font-size: 12px;
		}
		.dw {
			display: none;
		}
		.brand {
			font-size: 10px;
		}
		.lvl,
		.demo {
			display: none;
		}
		.kpi {
			gap: 3px;
			white-space: nowrap;
		}
	}
	@media (min-width: 860px) {
		.app {
			height: 100dvh;
			overflow: hidden;
		}
		.main {
			grid-template-columns: 1fr minmax(360px, 420px);
			grid-template-rows: 1fr;
			height: calc(100dvh - var(--top-h));
		}
		.scene {
			position: relative;
			inset: auto;
			height: auto;
			min-height: 0;
			margin: 16px;
			border: 3px solid transparent;
			border-image: var(--frame) 3 / 3px stretch;
		}
		.side {
			position: static;
			display: block;
			height: auto;
			min-height: 0;
			padding: 16px 16px 24px 0;
			overflow: auto;
			background: none;
			border: 0;
			.content {
				overflow: visible;
				padding: 0;
			}
		}
	}
</style>
