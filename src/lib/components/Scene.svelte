<script lang="ts">
	import { onMount } from 'svelte';
	import { findSpot, tailOf, type Head, type Spot } from '$lib/scene/bubbles';
	import { Office, type Rect, type SceneInput, type Sky, type Thing } from '$lib/scene/office';
	import { ROLE_NAME, ROLES, type OfficeEvent, type Role, type RunState, type Speaker, type Speech, type UpgradeId, type Vibe } from '$lib/types';

	type Target = Role | 'client' | Thing;
	let {
		run, hour, sky, bubbles = true, away = false, frozen = false, coffee = 0, reserve = 0, fill = false,
		vibe = 'normal', upgrades = [], event = null, sick = [], petted = false, onPick, onCamera, onArrive
	}: {
		run: RunState | null;
		hour: number;
		sky: Sky;
		bubbles?: boolean;
		away?: boolean;
		frozen?: boolean;
		coffee?: number;
		reserve?: number;
		fill?: boolean;
		vibe?: Vibe;
		upgrades?: UpgradeId[];
		event?: { kind: OfficeEvent; generator?: boolean } | null;
		sick?: Role[];
		petted?: boolean;
		onPick?: (what: Target, x: number, y: number) => void;
		onCamera?: () => void;
		/** false — клієнт зайшов і йде до столу, true — дійшов: до того він мовчить. */
		onArrive?: (there: boolean) => void;
	} = $props();
	const alert = $derived(event?.kind === 'alert');

	let stage: HTMLDivElement;
	let canvas: HTMLCanvasElement;
	let office: Office | null = null;
	let raf = 0;
	const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

	/**
	 * Бабли йдуть чергою по кожному мовцю: репліка висить стільки, скільки треба її прочитати
	 * (1,8 с + 45 мс на знак, від 2,4 до 6,5 с). Якщо черга росте — поточна поступається раніше (після 1,6 с),
	 * а найстаріші зайві відкидаються: бабли не відстають від того, що реально відбувається.
	 * Клієнта це не стосується: кожну його репліку показуємо повністю й по черзі, по 2,6 с —
	 * рівно стільки чекає вікно рішення (talk на сторінці).
	 * На телефоні одразу говорять не більше двох: три бабли там уже закривають людей. Решта чекає в черзі.
	 * На паузі (і коли відкрите меню) бабли стоять. Під час тривоги й відновлення з журналу — мовчать.
	 */
	type Shown = Speech & { until: number; at: number };
	let shown = $state<Partial<Record<Speaker, Shown>>>({});
	const queue: Partial<Record<Speaker, Speech[]>> = {};
	let lastSeq = 0;
	let runId = '';
	let now = $state(Date.now());
	const dur = (t: string) => Math.min(6500, Math.max(2400, 1800 + t.length * 45));
	const MIN_SHOWN = 1600, CLIENT_SHOWN = 2600;
	let frozenAt = 0;

	function silence() {
		for (const k of Object.keys(queue) as Speaker[]) delete queue[k];
		shown = {};
	}
	$effect(() => {
		const sp = run?.speech ?? [];
		const id = run?.id ?? '';
		const last = sp.at(-1)?.seq ?? 0;
		if (id !== runId) {
			// Бриф уже йшов (сторінку перезавантажили): минулі репліки не програємо наново, лише останню.
			if (id) lastSeq = sp.length > 3 ? last - 1 : 0;
			runId = id;
			silence();
		}
		if (!run) return;
		if (run.replaying) {
			lastSeq = last;
			silence();
			return;
		}
		for (const s of sp) if (s.seq > lastSeq) (queue[s.who] ??= []).push(s);
		lastSeq = Math.max(lastSeq, last);
	});
	$effect(() => {
		// усі виходять — розмови обриваються
		if (alert) silence();
	});

	function advance(t: number) {
		if (frozen || run?.paused || alert) {
			frozenAt ||= t;
			return;
		}
		if (frozenAt) {
			// після паузи кожен бабл досиджує свій залишок часу
			const d = t - frozenAt;
			frozenAt = 0;
			const next = { ...shown };
			for (const k of Object.keys(next) as Speaker[]) next[k] = { ...next[k]!, until: next[k]!.until + d, at: next[k]!.at + d };
			shown = next;
			return;
		}
		let changed = false;
		const next = { ...shown };
		const order = [...new Set(['client', ...Object.keys(queue), ...Object.keys(shown)])] as Speaker[];
		for (const who of order) {
			const cur = next[who];
			const q = queue[who];
			const client = who === 'client';
			if (!client && q && q.length > 2) q.splice(0, q.length - 2);
			if (cur && cur.until > t && !(q?.length && t - cur.at > (client ? CLIENT_SHOWN : MIN_SHOWN))) continue;
			// місце на телефоні звільниться — репліка піде; клієнт не чекає нікого
			if (q?.length && !cur && !client && fill && Object.keys(next).length >= 2) continue;
			if (q?.length && !cur && client && office?.clientWalking) continue;
			if (q?.length) {
				const s = q.shift()!;
				next[who] = { ...s, at: t, until: t + dur(s.text) };
				changed = true;
			} else if (cur) {
				delete next[who];
				changed = true;
			}
		}
		if (changed) shown = next;
	}

	const live = $derived(Object.values(shown).filter((s): s is Shown => !!s));

	const gptFor = $derived.by((): Role | null => {
		const asking = run ? ROLES.find((r) => run!.agents[r].status === 'gpt') : undefined;
		if (asking) return asking;
		const g = shown.gpt;
		return g && g.to ? g.to : null;
	});

	/**
	 * Іноді хтось бере ноут і працює в кріслі біля вікна: на кожному кроці один з трьох (або ніхто),
	 * лише той, хто зараз думає за своїм столом.
	 */
	const lounge = $derived.by((): Role | null => {
		if (!run) return null;
		const key = `${run.id}:${run.phase}:${run.task?.done ?? 0}`;
		let h = 0;
		for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
		const r = ([...ROLES, null, null] as (Role | null)[])[h % 5];
		return r && run.agents[r].spot === 'desk' && run.agents[r].status === 'thinking' ? r : null;
	});
	const agents = $derived(
		run ? (Object.fromEntries(ROLES.map((r) => [r, r === lounge ? { ...run!.agents[r], spot: 'armchair' as const } : run!.agents[r]])) as RunState['agents']) : null
	);

	/** Скільки нотаток на дошці: рівно по ходу брифу — від розбору до оплати, 12 наприкінці. */
	function boardNotes(r: RunState): number {
		const RANK: Partial<Record<RunState['phase'], number>> = {
			read: 0, huddle: 1, position: 2, pick_position: 2, naming: 3, pick_name: 3, logo: 4, pick_logo: 4,
			player_core: 5, rework_core: 5, client_core: 5, client_decision_core: 5,
			content: 8, images: 9, player_content: 10, rework_content: 10, client_content: 10, client_decision_content: 10, done: 12, failed: 0
		};
		const base = RANK[r.phase] ?? 0;
		const rounds = r.verdicts.filter((v) => v.stage === (base >= 8 ? 'content' : 'core')).length;
		return Math.min(12, base + (base >= 5 && base < 8 ? Math.min(3, rounds) : base >= 10 && base < 12 ? Math.min(2, rounds) : 0));
	}

	const input = $derived<SceneInput>({
		agents: agents ?? {
			strategist: { spot: 'desk', status: 'idle', burnout: 0 },
			copywriter: { spot: 'desk', status: 'idle', burnout: 0 },
			designer: { spot: 'desk', status: 'idle', burnout: 0 }
		},
		clientInOffice: run?.clientInOffice ?? false,
		gptFor,
		speaking: live.map((s) => s.who),
		board: {
			positioning: !!run?.elements.positioning,
			name: !!run?.elements.name,
			slogan: !!run?.elements.slogan,
			logo: !!run?.elements.logo,
			// з кожним кроком і колом на дошці більше нотаток
			notes: run ? boardNotes(run) : 0
		},
		logo: run?.elements.logo?.logo ?? null,
		hour,
		sky,
		reducedMotion: reduced,
		client: { gender: run?.brief.client.gender ?? 'm', look: run?.brief.client.look ?? 'leather' },
		away,
		coffee,
		clientMood: run?.verdicts.at(-1)?.mood,
		vibe,
		cat: { petted },
		upgrades,
		alert,
		blackout: event?.kind === 'blackout',
		sick
	});

	$effect(() => {
		// Спершу читаємо input — інакше, поки офісу ще нема, ефект не підпишеться на зміни.
		const i = input;
		office?.update(i);
	});
	$effect(() => {
		const v = { reserve, fill };
		office?.setView(v);
	});

	/**
	 * Камера. Тягнеш пальцем чи мишею — їде (коли є куди); коротке торкання — клік по людині чи предмету.
	 * Колесо миші, щипок на тачпаді (ctrl+wheel; у Safari — gesture*) і два пальці — наближення до точки під курсором.
	 * Подвійний клік чи тап по порожньому місцю — назад до всієї кімнати.
	 */
	const pts = new Map<number, { x: number; y: number }>();
	let pinch: { d: number; x: number; y: number } | null = null;
	let moved = false;
	let dragged = false;
	let panning = $state(false);
	let tap = { t: 0, x: 0, y: 0 };
	/** Клієнтські координати → CSS-пікселі всередині сцени (як у hit/thing/anchor). */
	const local = (cx: number, cy: number) => {
		const r = canvas.getBoundingClientRect();
		return { x: cx - r.left, y: cy - r.top };
	};
	function span() {
		const [a, b] = [...pts.values()];
		return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
	}
	function down(e: PointerEvent) {
		if (e.pointerType === 'mouse' && e.button !== 0) return;
		// Перший палець чи миша — новий жест; загублені pointerup з минулого не заважають.
		if (e.isPrimary) pts.clear();
		if (!pts.size) moved = dragged = false;
		pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pts.size === 2) {
			pinch = span();
			moved = dragged = true;
		}
	}
	function move(e: PointerEvent) {
		const p = pts.get(e.pointerId);
		if (!p || !office) return;
		if (e.pointerType === 'mouse' && !(e.buttons & 1)) {
			pts.delete(e.pointerId);
			return;
		}
		if (pts.size >= 2) {
			p.x = e.clientX;
			p.y = e.clientY;
			if (!pinch) return;
			const n = span();
			// Точка арту між пальцями: спершу масштаб навколо старої середини, потім — туди, куди вона з'їхала.
			const o = local(pinch.x, pinch.y);
			if (pinch.d > 0 && n.d > 0) office.zoomAt(n.d / pinch.d, o.x, o.y);
			office.panBy(n.x - pinch.x, n.y - pinch.y);
			onCamera?.();
			pinch = n;
			return;
		}
		const dx = e.clientX - p.x, dy = e.clientY - p.y;
		if (!moved) {
			if (Math.hypot(dx, dy) < 8 || !office.movable) return;
			moved = dragged = panning = true;
			try {
				canvas.setPointerCapture(e.pointerId);
			} catch {
				/* вказівник уже відпущено */
			}
		}
		office.panBy(dx, dy);
		onCamera?.();
		p.x = e.clientX;
		p.y = e.clientY;
	}
	function up(e: PointerEvent) {
		if (!pts.delete(e.pointerId)) return;
		// Лишився один палець — далі просто тягне, без стрибка; два з трьох — щипок від нової пари.
		pinch = pts.size >= 2 ? span() : null;
		if (pts.size) return;
		panning = false;
		if (moved || e.type !== 'pointerup') return;
		const t = performance.now();
		if (t - tap.t < 320 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 24) {
			tap.t = 0;
			// Другий клік уже не відкриває поп-ап у новому кадрі.
			// лише по порожньому місцю: подвійний клік по людині чи предмету — це два кліки, а не скидання камери
			const l = local(e.clientX, e.clientY);
			if (office && !office.hit(l.x, l.y) && !office.thing(l.x, l.y) && office.resetView()) {
				dragged = true;
				onCamera?.();
			}
		} else tap = { t, x: e.clientX, y: e.clientY };
	}

	function wheel(e: WheelEvent) {
		if (!office) return;
		// Над офісом колесо й щипок — камера, а не прокрутка чи масштаб сторінки. Поза полотном усе як було.
		e.preventDefault();
		if (e.ctrlKey && gesture) return;
		const { x, y } = local(e.clientX, e.clientY);
		// Firefox рахує рядками (3 на клац колеса), Chrome — пікселями (~100 на клац).
		const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? canvas.clientHeight : 1;
		const dx = e.deltaX * unit, dy = e.deltaY * unit;
		if (!e.ctrlKey && Math.abs(dx) > Math.abs(dy)) {
			office.panBy(-dx, 0);
			onCamera?.();
			return;
		}
		// Щипок на тачпаді приходить як ctrl+wheel з дрібними кроками — чутливіше; клац колеса ≈ ×1,22.
		const k = e.ctrlKey ? 0.01 : 0.002;
		office.zoomAt(Math.exp(Math.max(-0.4, Math.min(0.4, -dy * k))), x, y);
		onCamera?.();
	}
	// Safari на Mac: щипок тачпада — gesturestart/gesturechange з накопиченим scale, без ctrl+wheel.
	type Gesture = Event & { scale: number; clientX: number; clientY: number };
	let gesture = 0;
	function gstart(e: Event) {
		e.preventDefault();
		gesture = (e as Gesture).scale || 1;
	}
	function gchange(e: Event) {
		e.preventDefault();
		const g = e as Gesture;
		// На iPhone щипок уже рахують pointer-події двох пальців — тут лише гасимо масштаб сторінки.
		if (gesture && !pts.size && office && g.scale > 0) {
			const r = canvas.getBoundingClientRect();
			const p = Number.isFinite(g.clientX) ? local(g.clientX, g.clientY) : { x: r.width / 2, y: r.height / 2 };
			office.zoomAt(g.scale / gesture, p.x, p.y);
			onCamera?.();
		}
		gesture = g.scale || gesture;
	}
	function gend(e: Event) {
		e.preventDefault();
		gesture = 0;
	}

	const els: Partial<Record<Speaker, HTMLElement>> = $state({});
	const dots: Partial<Record<Speaker, HTMLElement>> = $state({});
	/** Де бабл стоїть відносно голови мовця і де намальований зараз (доїжджає плавно). */
	const spots: Partial<Record<Speaker, { dx: number; dy: number; l: number; t: number; seq: number }>> = {};
	/** Обидві форми бабла: звичайна й вузька. Вузька — коли для звичайної нема місця, щоб нікого не закрити. */
	const shapes: Partial<Record<Speaker, { key: string; wide: { w: number; h: number }; slim: { w: number; h: number }; isSlim: boolean }>> = {};
	function shapeOf(who: Speaker, el: HTMLElement, seq: number) {
		const key = `${seq}:${stage.clientWidth}:${document.fonts?.status}`;
		const known = shapes[who];
		if (known?.key === key) return known;
		const size = () => ({ w: el.offsetWidth, h: el.offsetHeight });
		el.classList.remove('slim');
		const wide = size();
		el.classList.add('slim');
		const slim = size();
		const isSlim = !!known?.isSlim && known.key.startsWith(`${seq}:`);
		el.classList.toggle('slim', isSlim);
		return (shapes[who] = { key, wide, slim, isSlim });
	}
	/** Кнопки й написи поверх офісу (пауза, бриф, «твій хід», «світла нема»): бабли їх обходять. Міряємо зрідка. */
	let buttons: Rect[] = [];
	let buttonsAt = 0;
	function measureButtons() {
		const o = stage.getBoundingClientRect();
		buttons = [...(stage.parentElement?.querySelectorAll(':scope > :not(.stage) button, :scope > button, :scope > .event') ?? [])]
			.map((e) => e.getBoundingClientRect())
			.filter((r) => r.width && r.height)
			.map((r) => ({ l: r.left - o.left, t: r.top - o.top, r: r.right - o.left, b: r.bottom - o.top }));
	}

	let there = true;
	function place() {
		now = Date.now();
		if (there === !!office?.clientWalking) onArrive?.((there = !there));
		advance(now);
		if (office && bubbles && live.length) {
			if (now - buttonsAt > 700) {
				buttonsAt = now;
				measureButtons();
			}
			const crowd = office.people();
			const people = crowd.flatMap((p) => (p.tag ? [p.box, p.tag] : [p.box]));
			const area = { l: 6, t: 6, r: stage.clientWidth - 6, b: stage.clientHeight - reserve - 6 };
			const taken = [...buttons];
			// спершу всі виміри, потім усі записи: інакше кожен бабл змушує браузер перераховувати розкладку посеред кадру
			const items = live
				// нова репліка в стані є вже зараз, а в DOM — з наступного кадру: доти міряли б текст попередньої
				.filter((s) => els[s.who]?.dataset.seq === String(s.seq))
				.map((s) => { const el = els[s.who], p = crowd.find((p) => p.who === s.who); return { s, el, me: p && { ...p.box, b: p.tag?.b ?? p.box.b }, shape: el && shapeOf(s.who, el, s.seq) }; })
				// клієнт ставиться першим, далі — хто вище
				.sort((x, y) => (x.s.who === 'client' ? -1 : y.s.who === 'client' ? 1 : (x.me?.t ?? 1e6) - (y.me?.t ?? 1e6)));
			for (const { s, el, me, shape } of items) {
				if (!el || !shape) continue;
				const dot = dots[s.who];
				// Джіпітенко говорить з «екрана» в нижньому лівому куті: якщо там хтось стоїть — посунеться.
				const gpt = s.who === 'gpt';
				if (gpt ? !gptFor : !me) {
					el.style.opacity = '0';
					if (dot) dot.style.opacity = '0';
					continue;
				}
				const who: Head = me ? { x: (me.l + me.r) / 2, top: me.t, bottom: me.b } : { x: area.l + shape.wide.w / 2, top: area.b + 4, bottom: area.b + 8 };
				const old = spots[s.who];
				const prev: Spot | undefined = old && old.seq === s.seq ? { l: who.x + old.dx, t: who.top + old.dy } : undefined;
				// форму міняємо, лише коли інша помітно краща: бабл не миготить між двома
				const tryOn = (slim: boolean) => { const { w, h } = slim ? shape.slim : shape.wide; return { slim, bw: w, bh: h, ...findSpot(w, h, who, people, taken, area, slim === shape.isSlim ? prev : undefined) }; };
				let pick = tryOn(shape.isSlim);
				if (pick.cost > 300 || shape.isSlim) {
					const other = tryOn(!shape.isSlim);
					if (other.cost + (shape.isSlim ? 60 : 200) < pick.cost || (shape.isSlim && other.cost < 120)) pick = other;
				}
				const { bw, bh, spot: at } = pick;
				if (pick.slim !== shape.isSlim) el.classList.toggle('slim', (shape.isSlim = pick.slim));
				taken.push({ l: at.l, t: at.t, r: at.l + bw, b: at.t + bh });
				// нова репліка стає одразу на місце; переїзд посеред репліки — плавний
				const k = prev && !reduced ? 0.2 : 1;
				const l = old && k < 1 ? old.l + (at.l - old.l) * k : at.l, t = old && k < 1 ? old.t + (at.t - old.t) * k : at.t;
				spots[s.who] = { dx: at.l - who.x, dy: at.t - who.top, l, t, seq: s.seq };
				el.style.opacity = '1';
				el.style.transform = `translate(${Math.round(l)}px, ${Math.round(t)}px)`;
				if (gpt) continue;
				const tail = tailOf({ l, t }, bw, bh, who);
				el.dataset.side = tail.side;
				el.style.setProperty('--tail', `${tail.at}px`);
				// далеко від голови — кілька крапок ведуть до того, хто говорить
				const dx = tail.to.x - tail.from.x, dy = tail.to.y - tail.from.y;
				if (dot) {
					dot.style.opacity = Math.hypot(dx, dy) > 22 ? '1' : '0';
					[...dot.children].forEach((c, i) => ((c as HTMLElement).style.transform = `translate(${Math.round(tail.from.x + dx * (0.28 + i * 0.26) - 3)}px, ${Math.round(tail.from.y + dy * (0.28 + i * 0.26) - 3)}px)`));
				}
			}
		}
		raf = requestAnimationFrame(place);
	}

	onMount(() => {
		office = new Office(canvas, stage, input);
		office.setView({ reserve, fill });
		if (import.meta.env.DEV) (window as unknown as { __office: Office }).__office = office;
		// Не пасивні: інакше preventDefault не спинить масштаб сторінки від щипка над офісом.
		const opt = { passive: false };
		canvas.addEventListener('wheel', wheel, opt);
		canvas.addEventListener('gesturestart', gstart, opt);
		canvas.addEventListener('gesturechange', gchange, opt);
		canvas.addEventListener('gestureend', gend, opt);
		raf = requestAnimationFrame(place);
		return () => {
			cancelAnimationFrame(raf);
			canvas.removeEventListener('wheel', wheel);
			canvas.removeEventListener('gesturestart', gstart);
			canvas.removeEventListener('gesturechange', gchange);
			canvas.removeEventListener('gestureend', gend);
			office?.destroy();
		};
	});

	/** Клієнт «друкує» репліку на очах: по ~35 знаків на секунду, довгу — швидше, щоб лишився час дочитати. */
	const typed = (s: Shown) => Math.max(1, Math.floor((now - s.at) / Math.min(28, 1300 / s.text.length)));
	const who = (s: Speaker) => (s === 'gpt' ? 'Джіпітенко' : s === 'client' ? run?.brief.client.name ?? 'Клієнт' : ROLE_NAME[s]);
</script>

<div class="stage" class:fill bind:this={stage}>
	<canvas
		bind:this={canvas}
		class:panning
		aria-label="Офіс агенції. Торкнись персонажа або предмета, щоб побачити, що можна зробити."
		onpointerdown={down}
		onpointermove={move}
		onpointerup={up}
		onpointercancel={up}
		onclick={(e) => {
			if (dragged) {
				dragged = false;
				return;
			}
			const r = canvas.getBoundingClientRect();
			const x = e.clientX - r.left, y = e.clientY - r.top;
			const what = office?.hit(x, y) ?? office?.thing(x, y);
			if (what && onPick) onPick(what, x, y);
		}}
	></canvas>
	{#if bubbles}
		{#each live as s (s.who)}
			{#if s.who !== 'gpt'}<div class="dots" class:client={s.who === 'client'} bind:this={dots[s.who]}><i></i><i></i><i></i></div>{/if}
			<div class="bubble" class:gpt={s.who === 'gpt'} class:client={s.who === 'client'} class:sys={s.kind === 'system'} data-seq={s.seq} bind:this={els[s.who]}>
				<span class="who">{who(s.who)}{s.who === 'gpt' && s.to ? ` → ${ROLE_NAME[s.to].toLowerCase()}` : ''}</span>
				<!-- ще не «надрукований» хвіст займає місце, але невидимий: бабл не росте й не стрибає -->
				<span class="text">{#if s.who === 'client'}{s.text.slice(0, typed(s))}<span class="later">{s.text.slice(typed(s))}</span>{:else}{s.who === 'gpt' && s.text.length > 170 ? `${s.text.slice(0, 168)}…` : s.text}{/if}</span>
			</div>
		{/each}
	{/if}
	{#if alert}<p class="alert">Повітряна тривога. Команда в укритті.</p>{/if}
</div>

<style lang="scss">
	.stage {
		position: relative;
		container-type: inline-size;
		width: 100%;
		height: 100%;
		overflow: hidden;
		background: var(--scene-bg);
		-webkit-user-select: none;
		user-select: none;
	}
	canvas {
		cursor: pointer;
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		display: block;
		image-rendering: pixelated;
		/* жести над офісом — камері: без прокрутки, масштабу сторінки й подвійного тапу браузера */
		touch-action: none;
		&.panning {
			cursor: grabbing;
		}
	}
	.bubble {
		position: absolute;
		left: 0;
		top: 0;
		max-width: min(230px, 64%);
		padding: 7px 10px 8px;
		background: var(--paper);
		color: var(--paper-ink);
		border: 2px solid #3a2414;
		font-size: 12.5px;
		line-height: 1.4;
		opacity: 0;
		pointer-events: none;
		white-space: pre-line;
		transition: opacity var(--t) var(--ease);
		&::after {
			content: '';
			position: absolute;
			bottom: -6px;
			left: calc(var(--tail, 50%) - 6px);
			width: 10px;
			height: 10px;
			background: var(--paper);
			border-right: 2px solid #3a2414;
			border-bottom: 2px solid #3a2414;
			transform: rotate(45deg);
		}
		&:global([data-side='t'])::after {
			bottom: auto;
			top: -6px;
			transform: rotate(225deg);
		}
		&:global([data-side='l'])::after,
		&:global([data-side='r'])::after {
			bottom: auto;
			top: calc(var(--tail, 50%) - 6px);
			left: -6px;
			transform: rotate(135deg);
		}
		&:global([data-side='r'])::after {
			left: auto;
			right: -6px;
			transform: rotate(-45deg);
		}
		&.gpt {
			max-width: min(300px, 46%);
			border-color: #1f8f7a;
			background: #dff7ef;
			&::after {
				background: #dff7ef;
			}
			.who {
				color: #1f8f7a;
			}
			&::after {
				display: none;
			}
		}
		&.client {
			border-color: #a3392b;
			background: #fde6dc;
			&::after {
				background: #fde6dc;
			}
			.who {
				color: #a3392b;
			}
			&::after {
				border-color: #a3392b;
			}
		}
		&.sys .text {
			color: #6d5236;
			font-style: italic;
		}
	}
	/* великий екран: офіс більший — і репліки теж */
	@container (min-width: 1200px) {
		.bubble {
			max-width: 290px;
			font-size: 15px;
		}
	}
	/* телефон: ширше й нижче — над головами мало місця */
	.fill .bubble {
		max-width: min(320px, 84%);
		padding: 5px 9px 6px;
		line-height: 1.32;
	}
	.bubble:global(.slim) {
		max-width: 168px;
	}
	.later {
		visibility: hidden;
	}
	.dots {
		position: absolute;
		inset: 0;
		pointer-events: none;
		opacity: 0;
		i {
			position: absolute;
			left: 0;
			top: 0;
			width: 6px;
			height: 6px;
			background: var(--paper);
			border: 1px solid #3a2414;
		}
		&.client i {
			background: #fde6dc;
			border-color: #a3392b;
		}
	}
	.alert {
		position: absolute;
		left: 50%;
		top: 14px;
		transform: translateX(-50%);
		width: max-content;
		max-width: calc(100% - 24px);
		padding: 7px 14px 8px;
		background: rgba(16, 17, 21, 0.88);
		color: var(--text);
		font-size: 14px;
		text-align: center;
		pointer-events: none;
	}
	.fill .alert {
		top: 54px;
	}
	.who {
		display: block;
		font-family: var(--pixel);
		font-size: 12px;
		color: #94785a;
		margin-bottom: 2px;
	}
</style>
