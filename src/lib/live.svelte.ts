import type { Access, BriefForm, GameAct, GameState, PlayerAct, RunState, StepRecord } from './types';

type KB = Record<'strategist' | 'copywriter' | 'designer', number>;
type Init = { game: GameState; demo: boolean; imagesDemo: boolean; kb: KB; access?: Access };

/** Скільки клієнт говорить одну репліку над головою; стільки ж тримаємо вердикт у таємниці. */
const LINE_MS = 2600;
const TALK_TAIL_MS = 500;
const TICK_MS = 100;
/** Скільки щонайбільше чекаємо, поки клієнт дійде до столу: у прихованій вкладці офіс стоїть, і він не дійде ніколи. */
const WALK_MS = 6000;

/** Стан гри на клієнті: гра з сервера, активний бриф — живим потоком SSE. */
export class Live {
	game = $state<GameState | null>(null);
	demo = $state(true);
	imagesDemo = $state(true);
	kb = $state<KB | null>(null);
	access = $state<Access>({ owner: false, briefsLeft: null });
	run = $state<RunState | null>(null);
	error = $state<string | null>(null);
	busy = $state(false);
	/** Ключ рішення, яке гравець щойно відправив: вікно ховається одразу, не чекаючи сервера. */
	sent = $state<string | null>(null);
	/** Коротке повідомлення внизу сцени (кава зварилась, піца приїхала). */
	toast = $state<string | null>(null);
	/** Клієнт ще договорює репліки над головою: вердикту поки не видно ніде. */
	talking = $state(false);
	/** Клієнт дійшов від дверей до столу (каже сцена): доти він мовчить, і час реплік не йде. */
	arrived = true;
	/** Рішення, яке вже було на екрані до завантаження сторінки: без сцени й без паузи на репліки. */
	private old = $state('');
	/** Що показувала бічна панель, поки клієнт не відкрив рота. */
	private before = $state<{ steps: StepRecord[]; status: string } | null>(null);
	/** Скільки вердиктів цього брифу вже проговорено: відповідь на дію може прийти пізніше за потік і бути старішою. */
	private told = 0;
	private toastTimer: ReturnType<typeof setTimeout> | undefined;
	private talkTimer: ReturnType<typeof setInterval> | undefined;
	private retryTimer: ReturnType<typeof setTimeout> | undefined;
	private pausing: Promise<unknown> = Promise.resolve();
	private es: EventSource | null = null;

	/** Рішення зʼявилось при гравцеві, а не дісталось після перезавантаження. */
	fresh = $derived(!!this.run && Live.key(this.run) !== this.old);

	/** Бриф для бічної панелі, думок і поп-апів: поки клієнт говорить — без його вердикту. */
	view = $derived.by((): RunState | null => {
		const r = this.run;
		if (!r || !this.talking) return r;
		const lines = new Set(r.verdicts.at(-1)?.lines ?? []);
		return {
			...r,
			status: this.before?.status ?? r.status,
			steps: this.before?.steps ?? r.steps,
			verdicts: r.verdicts.slice(0, -1),
			log: r.log.filter((l) => !l.spoiler && !(l.who === 'client' && lines.has(l.text)))
		};
	});

	constructor(init: Init) {
		this.apply(init);
		if (init.game.activeRun) this.connect(init.game.activeRun);
	}

	private apply(j: Partial<Init>) {
		if (j.game) this.game = j.game;
		if (j.demo !== undefined) this.demo = j.demo;
		if (j.imagesDemo !== undefined) this.imagesDemo = j.imagesDemo;
		if (j.kb) this.kb = j.kb;
		if (j.access) this.access = j.access;
	}

	private async api<T>(url: string, body?: unknown): Promise<T | null> {
		this.error = null;
		try {
			const r = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
			const j = await r.json();
			if (!r.ok) {
				this.error = j.error ?? 'Щось пішло не так.';
				return null;
			}
			return j as T;
		} catch {
			this.error = 'Немає звʼязку з сервером.';
			return null;
		}
	}

	async refresh() {
		const j = await this.api<Init>('/api/game');
		if (j) this.apply(j);
	}

	/** Новий стан брифу, звідки б не прийшов: з потоку, з відповіді на дію чи зі старту. */
	receive(s: RunState) {
		const prev = this.run;
		const same = !!prev && prev.id === s.id;
		// Перший стан після завантаження і все, що сервер програє з журналу, гравець уже бачив.
		if (!same || prev.replaying || s.replaying) {
			this.old = Live.key(s);
			this.told = s.verdicts.length;
			this.hush();
		} else if (s.verdicts.length > this.told) {
			this.told = s.verdicts.length;
			const v = s.verdicts.at(-1)!;
			if (!s.brief.custom && v.lines.length) this.listen(prev, v.lines.length);
		} else if (this.talking && !s.phase.startsWith('client_')) this.hush();
		const over = s.phase === 'done' && prev?.phase !== 'done';
		this.run = s;
		// Рішення дійшло, бриф пішов далі: те саме вікно (наприклад, збій кроку) може зʼявитись ще раз.
		if (this.sent && Live.key(s) !== this.sent) this.sent = null;
		if (over && same) this.refresh();
	}

	/** Клієнт говорить: рахуємо час реплік. На паузі бабли стоять — стоїть і відлік. */
	private listen(prev: RunState, lines: number) {
		this.hush();
		this.before = { steps: prev.steps, status: prev.status };
		this.talking = true;
		let left = lines * LINE_MS + TALK_TAIL_MS, walk = WALK_MS;
		this.talkTimer = setInterval(() => {
			if (this.run?.paused) return;
			if (!this.arrived && (walk -= TICK_MS) > 0) return;
			left -= TICK_MS;
			if (left <= 0) this.hush();
		}, TICK_MS);
	}

	private hush() {
		clearInterval(this.talkTimer);
		this.talking = false;
		this.before = null;
	}

	connect(id: string) {
		// на сервері (SSR) потоку подій нема — підключаємось уже в браузері
		if (typeof EventSource === 'undefined') return;
		this.es?.close();
		clearTimeout(this.retryTimer);
		const es = new EventSource(`/api/runs/${id}/events`);
		this.es = es;
		es.onmessage = (e) => this.receive((JSON.parse(e.data) as { state: RunState }).state);
		es.onerror = () => {
			// Обрив звʼязку браузер лагодить сам; закрито — сервер не знає такого брифу або ще піднімається.
			if (es.readyState !== EventSource.CLOSED || this.es !== es || this.run?.phase === 'done') return;
			this.retryTimer = setTimeout(async () => {
				await this.refresh();
				if (this.es !== es) return;
				if (this.error || this.game?.activeRun === id) this.connect(id);
				else {
					this.run = null;
					this.say('Бриф повернувся у вхідні');
				}
			}, 2500);
		};
	}

	async start(input: { briefId?: string; custom?: BriefForm }) {
		this.busy = true;
		const j = await this.api<{ id: string; state: RunState }>('/api/runs', input);
		this.busy = false;
		if (!j) return false;
		this.receive(j.state);
		this.connect(j.id);
		await this.refresh();
		return true;
	}

	say(text: string) {
		this.toast = text;
		clearTimeout(this.toastTimer);
		this.toastTimer = setTimeout(() => (this.toast = null), 3200);
	}

	/** Ключ поточного рішення: фаза + кількість вердиктів + чи ще можна правки. */
	static key(r: RunState | null) {
		return r ? `${r.phase}:${r.verdicts.length}:${r.editAvailable}:${r.rerolls}:${r.changed.length}` : '';
	}

	async act(body: PlayerAct) {
		if (!this.run) return false;
		const key = Live.key(this.run);
		if (body.action !== 'pause') this.sent = key;
		this.busy = true;
		const j = await this.api<{ state: RunState }>(`/api/runs/${this.run.id}/act`, body);
		this.busy = false;
		if (j) this.receive(j.state);
		else this.sent = null;
		return !!j;
	}

	/** Пауза й зняття з паузи — строго по черзі: швидке «відкрив-закрив меню» не лишить бриф стояти. */
	pause(on: boolean) {
		this.pausing = this.pausing.then(() => (this.run && this.run.phase !== 'done' && this.run.paused !== on ? this.act({ action: 'pause', on }) : false));
		return this.pausing;
	}

	async gameAction(body: GameAct) {
		this.busy = true;
		const j = await this.api<{ game: GameState; note?: string; access?: Access }>('/api/game', body);
		this.busy = false;
		if (j) this.apply(j);
		if (j?.note) this.say(j.note);
		if (j && body.action === 'reset') {
			this.es?.close();
			clearTimeout(this.retryTimer);
			this.hush();
			this.run = null;
			this.sent = null;
		}
		return !!j;
	}

	close() {
		this.es?.close();
		clearTimeout(this.retryTimer);
		clearInterval(this.talkTimer);
		clearTimeout(this.toastTimer);
	}
}
