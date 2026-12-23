import { ROLES, ROLE_NAME, type LogoSpec, type Role, type Speaker, type Spot, type UpgradeId, type Vibe } from '$lib/types';
import { BACK, BODY, CAT, CAT_PALETTE, EMOTE, FACE, LEGS, PALETTE, SPRITE_H, SPRITE_W, clientSprite, withFace, type CatPose, type Expr, type SpriteId } from './sprites';

/**
 * Ізометричний офіс у справжній піксельній сітці, як у Stardew Valley: сцена малюється в маленьке
 * полотно 358×270 (1 логічний піксель = 1 піксель арту), а на екран збільшується без згладжування.
 * Сцена може все (тіні, гострі кути, кольори агентів), обгортка — за правилами інтерфейсу.
 */

export type Sky = 'clear' | 'clouds' | 'rain' | 'snow' | 'storm' | 'fog';

export interface SceneInput {
	agents: Record<Role, { spot: Spot; status: string; burnout: number; morale?: number }>;
	clientInOffice: boolean;
	gptFor: Role | null;
	speaking: Speaker[];
	board: { positioning: boolean; name: boolean; slogan: boolean; logo: boolean; notes?: number };
	logo: LogoSpec | null;
	hour: number;
	sky: Sky;
	reducedMotion: boolean;
	client: { gender: 'm' | 'f'; look: 'leather' | 'suit' | 'casual' | 'creative' | 'farmer' | 'sport' };
	/** Вихідний: усі йдуть у двері й зникають. */
	away: boolean;
	/** Скільки кави в колбі, 0..1. Пара йде, лише коли кава є. */
	coffee?: number;
	/** Настрій клієнта 0..100: від нього обличчя, коли він говорить. */
	clientMood?: number;
	/** Як тримається команда: бадьорі усміхаються, сонні сутуляться й куняють. На роботу не впливає — лише вигляд. */
	vibe?: Vibe;
	/** Є — у кімнаті живе кіт. petted: сьогодні вже погладили; коли стає true — мружиться, над ним серце. */
	cat?: { petted?: boolean };
	/** Куплене в офіс: кожна річ стоїть у кімнаті, крізь неї не ходять. */
	upgrades?: UpgradeId[];
	/** Повітряна тривога: усі виходять і не повертаються до відбою. */
	alert?: boolean;
	/** Світла нема: лампи й екрани темні. З генератором — працюють. */
	blackout?: boolean;
	/** На лікарняному — в офісі їх нема. */
	sick?: Role[];
	/** Для кадрів меню: хто де стоїть, з яким обличчям і що в руках. */
	still?: Still;
}

export interface Still {
	place?: Partial<Record<SpriteId, { gx: number; gy: number }>>;
	expr?: Partial<Record<SpriteId, Expr>>;
	emote?: Partial<Record<SpriteId, keyof typeof EMOTE | null>>;
	/** Сидить на офісному кріслі посеред кімнати (перегони). */
	chair?: SpriteId[];
	mic?: SpriteId;
	stickers?: SpriteId;
	party?: boolean;
	cat?: { gx: number; gy: number; h?: number; pose: CatPose; left?: boolean };
}

/* ─────────── геометрія ─────────── */
const TW = 24, TH = 12, GW = 8, GH = 6, WH = 80, PAD = 11;
const OX = GH * TW + PAD;
const OY = WH + PAD;
export const SCENE_W = (GW + GH) * TW + PAD * 2; // 358
export const SCENE_H = (GW + GH) * TH + WH + PAD * 2; // 270
/** Сама кімната всередині арту — без порожнього поля PAD по краях. */
const ROOM_W = (GW + GH) * TW, ROOM_H = (GW + GH) * TH + WH;
/** Скільки кімнати можна сховати за край рами (карниз і кути), щоб узяти наступний цілий крок масштабу. */
const CROP = 1.08;
/** Наскільки можна наблизити офіс понад «вся кімната в кадрі». */
const ZOOM_MAX = 3;

type P = { x: number; y: number };
const s = (gx: number, gy: number): P => ({ x: OX + (gx - gy) * TW, y: OY + (gx + gy) * TH });
const wL = (d: number, h: number): P => ({ x: OX - d * TW, y: OY + d * TH - h });
const wR = (d: number, h: number): P => ({ x: OX + d * TW, y: OY + d * TH - h });
const at = (gx: number, gy: number, h: number): P => { const p = s(gx, gy); return { x: p.x, y: p.y - h }; };

/** Детермінований шум: однаковий кадр щоразу (тести, скріншоти). */
const hash = (a: number, b = 0) => {
	let h = (a * 374761393 + b * 668265263) | 0;
	h = (h ^ (h >>> 13)) * 1274126177;
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/* ─────────── палітра в дусі Stardew ─────────── */
const C = {
	ink: '#2e1d16',
	// стіни: тепла шпалера з візерунком, дерев'яні панелі знизу
	wallL: '#f2d9b0', wallLs: '#e7c896', wallLdot: '#d9b07a',
	wallR: '#e9c895', wallRs: '#ddb67e', wallRdot: '#c99d63',
	panel: '#9b6a42', panelLt: '#b5804f', panelDk: '#7a5032', rail: '#c8925a',
	crown: '#a87848', crownLt: '#cf9c63',
	// підлога: дошки трьох тонів
	plank: ['#c78a52', '#bd7f4a', '#d09659', '#b87a45'],
	plankLine: '#8f5a33', plankGrain: '#a96f40',
	wood: '#a8703f', woodTop: '#c58c55', woodLt: '#dba86d', woodDk: '#7d4f2c', woodDkr: '#5e3a20',
	metal: '#8e9aa6', metalDk: '#5f6a75', metalTop: '#b3bec8',
	screen: '#24372f', screenOn: '#7fd29a', screenOn2: '#c3f0cf',
	rug: '#a34a3d', rugIn: '#c76b52', rugPat: '#e8b46a', rugEdge: '#6e2f28',
	leaf: '#5aa04a', leafDk: '#3a7a36', leafLt: '#8cc86a', leafInk: '#24502a',
	pot: '#c9704a', potDk: '#9a4f32', potLt: '#e3936a',
	paper: '#fdf8ec', paperDk: '#e6dcc4', mug: '#f6f2ea', coffee: '#6b4226',
	door: '#8a5a38', doorDk: '#64402a', doorLt: '#a87048', brass: '#f0c35a',
	cork: '#c9935a', corkDk: '#a87240',
	gpt: '#5ee6c8', gptDk: '#1f8f7a',
	sofa: '#7a3f4f', sofaLt: '#9c5466', sofaDk: '#5a2c3a',
	book: ['#c8463a', '#3f6fae', '#e0a43a', '#4f8f4a', '#8a52a8', '#d9734a', '#2f7f86', '#a8a038'],
	bulb: ['#ffd27a', '#ff9f6b', '#9fe0a0', '#ffb3d1', '#9fd0ff']
};

/* ─────────── місця ─────────── */
/** Столи під задньою стіною; людина сидить перед столом на кріслі, спиною до глядача, екран дивиться на нас. */
const DESKS: Record<Role, { gx: number; gy: number }> = { strategist: { gx: 0.75, gy: 0.3 }, copywriter: { gx: 3.15, gy: 0.3 }, designer: { gx: 5.55, gy: 0.3 } };
const DESK_W = 1.55, DESK_D = 0.9, DESK_H = 16;
/** Крісло біля вікна: туди іноді йдуть з ноутом. */
const ARMCHAIR = { gx: 0.62, gy: 4.02 };
/** Двері в лівій стіні (проріз gy 4,6…5,65): точка одразу за порогом у кімнаті й точка за дверима, де людини вже не видно. */
const DOOR_IN = { gx: 0.42, gy: 5.12 };
const DOOR_OUT = { gx: -0.55, gy: 5.12 };
/** Наскільки людину видно: за дверима 0, на порозі проявляється, у кімнаті 1. */
const doorVis = (c: { gx: number }) => Math.max(0, Math.min(1, (c.gx - DOOR_OUT.gx) / (0.2 - DOOR_OUT.gx)));
/** Дверний проріз і смужка підлоги перед ним: крізь це видно того, хто стоїть на порозі. */
const DOORWAY = [wL(4.6, 0), wL(5.65, 0), wL(5.65, 49), wL(4.6, 49)];
const APRON = [s(0, 4.6), s(0.4, 4.6), s(0.4, 5.65), s(0, 5.65)];
const SPOTS: Record<Role, Record<Spot, { gx: number; gy: number }>> = {
	strategist: { desk: { gx: 1.45, gy: 1.55 }, table: { gx: 1.35, gy: 4 }, board: { gx: 0.5, gy: 2.1 }, coffee: { gx: 5.75, gy: 4.25 }, away: DOOR_OUT, armchair: ARMCHAIR },
	copywriter: { desk: { gx: 3.85, gy: 1.55 }, table: { gx: 3.4, gy: 2.95 }, board: { gx: 0.5, gy: 2.1 }, coffee: { gx: 5.85, gy: 5.45 }, away: DOOR_OUT, armchair: ARMCHAIR },
	designer: { desk: { gx: 6.25, gy: 1.55 }, table: { gx: 5.3, gy: 4.95 }, board: { gx: 0.5, gy: 2.1 }, coffee: { gx: 7.5, gy: 5.75 }, away: DOOR_OUT, armchair: ARMCHAIR }
};
const CLIENT_TABLE = { gx: 4.1, gy: 5.8 };
/** Від дверей клієнт іде краєм кімнати, перед килимом: навпростець він проходив крізь стратегиню. */
const CLIENT_WAY = { gx: 2.4, gy: 5.8 };

/* ─────────── обхід меблів ─────────── */
type G = { gx: number; gy: number };
const CELL = 0.2;
const COLS = Math.round(GW / CELL), ROWS_N = Math.round(GH / CELL);
/** Перешкоди на підлозі (gx1, gy1, gx2, gy2): столи, стіл нарад, крісло, кавовий куток, коробка, вазони, торшер. */
type Box = [number, number, number, number];
const OBSTACLES: Box[] = [
	[0.75, 0.3, 2.3, 1.2], [3.15, 0.3, 4.7, 1.2], [5.55, 0.3, 7.1, 1.2],
	[2.2, 3.6, 4.6, 5.2], [6.5, 3.9, 7.9, 4.95], [7.3, 2.35, 7.92, 2.97],
	[0.15, 0.15, 0.7, 0.7], [GW - 0.75, 0.15, GW - 0.15, 0.7],
	// вазон біля кави: під ним лишається прохід до місця дизайнера, інакше він ішов навпростець крізь стіл
	[6.62, 5.2, 6.9, 5.5]
];
/** Диван стає на місце крісла, і торшер відсувається до дошки. Генератор — на майданчику за кімнатою, проходу не займає. */
const SOFA = { gx: 0.15, gy: 2.75, d: 1.65 };
const lampAt = (up: UpgradeId[]) => ({ gx: 0.35, gy: up.includes('sofa') ? 2.55 : 3.25 });
/** Рослини й друга лампа: торшер між столами копірайтера й дизайнера, два вазони праворуч. */
const LAMP2 = { gx: 5.12, gy: 0.42 };
const PLANTS = [{ gx: 7.6, gy: 1.85 }, { gx: 7.6, gy: 3.42 }];
/** Майданчик за правим краєм: генератор не стоїть там, де дихають люди. */
const PAD_OUT = { gx: 8.04, gy: 2.5, w: 0.62, d: 1.1 };
function obstacles(up: UpgradeId[]): Box[] {
	const near = (p: { gx: number; gy: number }, r: number): Box => [p.gx - r, p.gy - r, p.gx + r, p.gy + r];
	return [
		...OBSTACLES,
		up.includes('sofa') ? [SOFA.gx, SOFA.gy, SOFA.gx + 0.8, SOFA.gy + SOFA.d] : [0.15, 3.6, 0.95, 4.4],
		near(lampAt(up), 0.14),
		...(up.includes('plants') ? [near(LAMP2, 0.14), ...PLANTS.map((p) => near(p, 0.18))] : [])
	];
}
/** Від набору меблів: у меню й у грі офіси різні. */
const BLOCKED = new Map<string, boolean[]>();
function blocked(up: UpgradeId[]): boolean[] {
	const key = [...up].sort().join();
	const known = BLOCKED.get(key);
	if (known) return known;
	const m = 0.14, list = obstacles(up);
	const grid: boolean[] = [];
	for (let y = 0; y < ROWS_N; y++)
		for (let x = 0; x < COLS; x++) {
			const cx = (x + 0.5) * CELL, cy = (y + 0.5) * CELL;
			grid.push(cx < 0.12 || cy < 0.12 || cx > GW - 0.12 || cy > GH - 0.12 || list.some(([a, b, c, d]) => cx > a - m && cx < c + m && cy > b - m && cy < d + m));
		}
	BLOCKED.set(key, grid);
	return grid;
}
const cellOf = (p: G) => [Math.max(0, Math.min(COLS - 1, Math.floor(p.gx / CELL))), Math.max(0, Math.min(ROWS_N - 1, Math.floor(p.gy / CELL)))];
function clearLine(a: G, b: G, up: UpgradeId[]): boolean {
	const B = blocked(up);
	const [ax, ay] = cellOf(a), [bx, by] = cellOf(b);
	const n = Math.ceil(Math.hypot(b.gx - a.gx, b.gy - a.gy) / (CELL / 3));
	for (let i = 1; i < n; i++) {
		const [x, y] = cellOf({ gx: a.gx + ((b.gx - a.gx) * i) / n, gy: a.gy + ((b.gy - a.gy) * i) / n });
		// клітинки старту й цілі прохідні, як і в A*: інакше ціль біля стіни дає зайвий гачок наприкінці шляху
		if ((x === ax && y === ay) || (x === bx && y === by)) continue;
		if (B[y * COLS + x]) return false;
	}
	return true;
}
/** Чи точка всередині меблів (без запасу, який обходить пошук шляху). */
export const inFurniture = (p: G, up: UpgradeId[] = []) => obstacles(up).some(([a, b, c, d]) => p.gx > a && p.gx < c && p.gy > b && p.gy < d);
/** A* по сітці 0,2 клітинки; старт і ціль завжди прохідні (крісло, стілець — це цілі). Шлях спрямлюється. */
export function findPath(from: G, to: G, up: UpgradeId[] = []): G[] {
	if (clearLine(from, to, up)) return [to];
	const B = blocked(up);
	const [sx, sy] = cellOf(from), [ex, ey] = cellOf(to);
	const idx = (x: number, y: number) => y * COLS + x;
	const open = new Map<number, number>([[idx(sx, sy), 0]]);
	const g = new Map<number, number>([[idx(sx, sy), 0]]);
	const prev = new Map<number, number>();
	const h = (x: number, y: number) => Math.hypot(x - ex, y - ey);
	let found = false;
	for (let guard = 0; guard < 4000 && open.size; guard++) {
		let cur = -1, best = Infinity;
		for (const [k, f] of open) if (f < best) { best = f; cur = k; }
		open.delete(cur);
		const cx = cur % COLS, cy = Math.floor(cur / COLS);
		if (cx === ex && cy === ey) { found = true; break; }
		for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
			const nx = cx + dx, ny = cy + dy;
			if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS_N) continue;
			const k = idx(nx, ny);
			if (B[k] && !(nx === ex && ny === ey)) continue;
			if (dx && dy && (B[idx(cx + dx, cy)] || B[idx(cx, cy + dy)])) continue;
			const ng = (g.get(cur) ?? 0) + Math.hypot(dx, dy);
			if (ng < (g.get(k) ?? Infinity)) { g.set(k, ng); prev.set(k, cur); open.set(k, ng + h(nx, ny)); }
		}
	}
	if (!found) return [to];
	const cells: G[] = [];
	for (let k = idx(ex, ey); k !== idx(sx, sy); k = prev.get(k)!) cells.unshift({ gx: ((k % COLS) + 0.5) * CELL, gy: (Math.floor(k / COLS) + 0.5) * CELL });
	cells[cells.length - 1] = to;
	// спрямлення: від точки — до найдальшої видимої
	const out: G[] = [];
	let at = from;
	let i = 0;
	while (i < cells.length) {
		let j = cells.length - 1;
		while (j > i && !clearLine(at, cells[j], up)) j--;
		out.push(cells[j]);
		at = cells[j];
		i = j + 1;
	}
	return out;
}

/** Предмети, з якими можна взаємодіяти кліком. */
export type Thing = 'coffee' | 'pizza' | 'door' | 'cat';
/** Прямокутник у CSS-пікселях сцени. */
export interface Rect { l: number; t: number; r: number; b: number }

/* ─────────── кіт: де буває ─────────── */
/** h — висота місця над підлогою (тоді floor — звідки стрибає), depth — порядок малювання поверх меблів. */
export interface CatSpot { gx: number; gy: number; h?: number; floor?: G; depth?: number; sleep?: boolean; left?: boolean }
export function catSpots(up: UpgradeId[]): CatSpot[] {
	const sofa = up.includes('sofa');
	return [
		{ gx: 2.85, gy: 1.7, sleep: true }, // пляма сонця посеред кімнати
		{ gx: 2.72, gy: 0.14, h: 27, floor: { gx: 2.72, gy: 0.62 }, depth: 0.7 }, // підвіконня
		sofa ? { gx: 0.58, gy: 3.2, h: 10, floor: { gx: 1.25, gy: 3.2 }, depth: 3.85, sleep: true } : { gx: 0.58, gy: 3.98, h: 11, floor: { gx: 1.25, gy: 3.98 }, depth: 5.5, sleep: true },
		{ gx: 3.42, gy: 0.98, h: 17, floor: { gx: 3.2, gy: 1.5 }, depth: 4.8 }, // папери копірайтера
		{ gx: 7.61, gy: 2.68, h: 13, floor: { gx: 7.05, gy: 2.68 }, depth: 10.1, sleep: true, left: true }, // коробка: куди ж без неї
		{ gx: 4.4, gy: 2.7 }
	];
}
/** Поки в офісі нікого через тривогу, кіт чекає біля дверей. */
const CAT_WAITS: CatSpot = { gx: 1.15, gy: 5.05, left: true };
const CAT_ON_SEAT = 2;

export class Office {
	private ctx: CanvasRenderingContext2D;
	/** Полотно арту в справжній роздільності; на екран — збільшення без згладжування. */
	private art: HTMLCanvasElement;
	private o: CanvasRenderingContext2D;
	private S = 1;
	private TX = 0;
	private TY = 0;
	private DPR = 1;
	private pos: Record<SpriteId, { gx: number; gy: number; tx: number; ty: number; path?: G[]; wait?: number; walk?: number; enter?: boolean }>;
	/** Двері: 0 — зачинені, 1 — відчинені; doorHold — скільки ще тримати відчиненими після останнього, хто пройшов. */
	private door = 0;
	private doorHold = 0;
	private raf = 0;
	private last = 0;
	private t = 0;
	private input: SceneInput;
	private ro: ResizeObserver;
	private hidden = false;
	/** Кіт: spot — куди йде або де сидить; jump — 0..1, поки стрибає між підлогою й меблями. */
	private cat = { gx: 2.85, gy: 1.7, h: 0, spot: 0, waits: false, sleep: true, until: 24, n: 0, left: false, walk: 0, path: [] as G[], jump: null as null | { from: G & { h: number }; to: G & { h: number }; k: number } };
	private pettedAt = -9;
	/** Клієнт щойно переступив поріг: команда обертається. */
	private noticeAt = -9;

	constructor(private canvas: HTMLCanvasElement, private stage: HTMLElement, input: SceneInput) {
		this.ctx = canvas.getContext('2d')!;
		this.art = document.createElement('canvas');
		this.art.width = SCENE_W;
		this.art.height = SCENE_H;
		this.o = this.art.getContext('2d')!;
		this.input = input;
		this.pos = {
			strategist: { ...SPOTS.strategist.desk, tx: 0, ty: 0 },
			copywriter: { ...SPOTS.copywriter.desk, tx: 0, ty: 0 },
			designer: { ...SPOTS.designer.desk, tx: 0, ty: 0 },
			client: { ...DOOR_OUT, tx: 0, ty: 0 }
		};
		for (const k of Object.keys(this.pos) as SpriteId[]) { this.pos[k].tx = this.pos[k].gx; this.pos[k].ty = this.pos[k].gy; }
		this.ro = new ResizeObserver(() => this.fit());
		this.ro.observe(stage);
		this.fit();
		this.update(input);
		// хто на лікарняному чи в укритті на момент відкриття сторінки — того вже нема, без сцени виходу
		for (const r of ROLES) if (input.alert || input.sick?.includes(r)) this.pos[r] = { ...DOOR_OUT, tx: DOOR_OUT.gx, ty: DOOR_OUT.gy };
		document.addEventListener('visibilitychange', this.onVis);
		this.raf = requestAnimationFrame(this.loop);
	}

	destroy() {
		cancelAnimationFrame(this.raf);
		this.ro.disconnect();
		document.removeEventListener('visibilitychange', this.onVis);
	}

	private onVis = () => {
		this.hidden = document.hidden;
		// Кадр, замовлений до приховування, браузер виконає після повернення: скасовуємо його, інакше циклів стає два, три…
		cancelAnimationFrame(this.raf);
		if (!this.hidden) { this.last = 0; this.raf = requestAnimationFrame(this.loop); }
	};

	private get up(): UpgradeId[] {
		return this.input.upgrades ?? [];
	}
	/** Світла справді нема: відключення й без генератора. */
	private get dark(): boolean {
		return !!this.input.blackout && !this.up.includes('generator');
	}

	update(input: SceneInput) {
		if (input.cat?.petted && this.input.cat && !this.input.cat.petted) this.pettedAt = this.t;
		if ((input.upgrades ?? []).join() !== this.up.join()) this.bg = null;
		this.input = input;
		let queue = 0;
		const go = (k: SpriteId, t: G) => {
			const c = this.pos[k];
			if (c.tx === t.gx && c.ty === t.gy) return;
			c.tx = t.gx;
			c.ty = t.gy;
			// Крізь двері — лише через поріг: за стіною сітки нема, тож шлях = поріг + обхід меблів у кімнаті.
			const fromOut = c.gx < 0.05, toOut = t.gx < 0;
			if (fromOut && toOut) { c.path = [t]; return; }
			const via = k === 'client' && (fromOut || toOut) ? [CLIENT_WAY] : [];
			const stops = [...via, toOut ? DOOR_IN : t];
			let at: G = fromOut ? DOOR_IN : c;
			c.path = fromOut ? [DOOR_IN] : [];
			for (const to of stops) { c.path.push(...findPath(at, to, this.up)); at = to; }
			if (toOut) c.path.push(t);
			// хто заходить разом (повернулись з вихідного) — по одному, а не купою в одній точці
			if (fromOut) c.wait = 0.55 * queue++;
			c.enter = fromOut && k === 'client';
		};
		const pl = input.still?.place ?? {};
		for (const r of ROLES) go(r, pl[r] ?? SPOTS[r][input.away || input.alert || input.sick?.includes(r) ? 'away' : input.agents[r].spot]);
		go('client', pl.client ?? (input.clientInOffice && !input.alert ? CLIENT_TABLE : DOOR_OUT));
		if (input.reducedMotion) for (const k of Object.keys(this.pos) as SpriteId[]) { const c = this.pos[k]; c.gx = c.tx; c.gy = c.ty; c.path = undefined; c.wait = 0; }
	}

	/**
	 * Як показувати офіс. На телефоні він — фон на весь екран: reserve — скільки знизу закриває шторка інтерфейсу,
	 * fill — збільшити, щоб кімната заповнила видиму висоту (боки тоді виходять за край і їх видно, якщо потягнути).
	 * Поверх цього — наближення гравця: zoom 1 = як вписано, до ZOOM_MAX — ближче (колесо, щипок, два пальці).
	 */
	private view = { reserve: 0, fill: false };
	private pan = { x: 0, y: 0 };
	private zoom = 1;
	/** Розмір сцени в CSS-пікселях з останнього вимірювання (fit). */
	private W = 320;
	private H = 240;

	setView(v: { reserve?: number; fill?: boolean }) {
		if ((v.reserve ?? this.view.reserve) === this.view.reserve && (v.fill ?? this.view.fill) === this.view.fill) return;
		// Телефон ↔ компʼютер: інший базовий масштаб — наближення й зсув з нуля.
		if (v.fill !== undefined && v.fill !== this.view.fill) { this.zoom = 1; this.pan.x = this.pan.y = 0; }
		Object.assign(this.view, v);
		this.fit();
	}

	/** Потягнути камеру пальцем чи мишею (CSS-пікселі). Кадр домалює loop. */
	panBy(dx: number, dy: number) {
		this.pan.x += dx;
		this.pan.y += dy;
		this.layout();
	}

	/** Наблизити (f > 1) чи віддалити (f < 1) так, щоб точка (x, y) сцени лишилась під курсором чи пальцями. */
	zoomAt(f: number, x: number, y: number) {
		if (!Number.isFinite(f) || f <= 0) return;
		const z = Math.min(ZOOM_MAX, Math.max(1, this.zoom * f));
		if (z === this.zoom) return;
		const S0 = this.S, X0 = this.TX, Y0 = this.TY;
		this.zoom = z;
		this.layout();
		// Масштаб іде кроками в піксель пристрою: поки крок не змінився — картинка стоїть.
		if (this.S === S0) return;
		this.pan.x += x - ((x - X0) * this.S) / S0 - this.TX;
		this.pan.y += y - ((y - Y0) * this.S) / S0 - this.TY;
		this.layout();
	}

	/** Назад до всієї кімнати. true — якщо камера справді зрушила. */
	resetView(): boolean {
		if (this.zoom === 1 && !this.pan.x && !this.pan.y) return false;
		this.zoom = 1;
		this.pan.x = this.pan.y = 0;
		this.layout();
		return true;
	}

	/** Чи є куди тягнути камеру: кімната більша за видиму частину сцени. */
	get movable(): boolean {
		// Не наближено — кімната стоїть у рамі, навіть якщо кут карниза сховався за край.
		if (!this.view.fill && this.zoom === 1) return false;
		const visH = Math.max(140, this.H - this.view.reserve);
		return SCENE_W * this.S > this.W + 0.5 || SCENE_H * this.S > visH + 0.5;
	}

	private fit() {
		this.W = this.stage.clientWidth || 320;
		this.H = this.stage.clientHeight || 240;
		this.DPR = Math.min(window.devicePixelRatio || 1, 2);
		const cw = Math.round(this.W * this.DPR), ch = Math.round(this.H * this.DPR);
		if (this.canvas.width !== cw) this.canvas.width = cw;
		if (this.canvas.height !== ch) this.canvas.height = ch;
		this.layout();
		this.draw();
	}

	/** Масштаб і зсув з виміряного розміру, наближення й панорами. Без перемальовування — кадр малює loop. */
	private layout() {
		const w = this.W, h = this.H;
		const visH = Math.max(140, h - this.view.reserve);
		const contain = Math.min(w / SCENE_W, visH / SCENE_H);
		// На телефоні — ближче: кімната ширша за екран, люди більші, а куток з дверима чи кавою видно, якщо потягнути.
		const step = 1 / this.DPR;
		let base = this.view.fill ? Math.max(contain, Math.min(Math.max(visH / SCENE_H, (w * 1.4) / SCENE_W), (w * 2) / SCENE_W)) : contain;
		// Крок — один піксель пристрою: на DPR 2 масштаб 2,5 лишається чітким.
		if (base >= 1) base = Math.max(1, Math.floor(base * this.DPR + 1e-6) / this.DPR);
		if (!this.view.fill) {
			// Цілий крок униз лишав до третини рами порожньою: беремо більший, якщо за край іде лише карниз.
			const next = base < 1 ? 1 : base + step;
			if (ROOM_W * next <= w * CROP && ROOM_H * next <= visH * CROP) base = next;
		}
		const raw = this.zoom === 1 ? base : Math.min(base * this.zoom, Math.max(base, contain * ZOOM_MAX));
		this.S = raw < 1 ? raw : Math.max(1, Math.floor(raw * this.DPR + 1e-6) / this.DPR);
		const aw = SCENE_W * this.S, ah = SCENE_H * this.S;
		const cx = (w - aw) / 2;
		// не влазить у висоту — ховається стеля, а не підлога з людьми
		const cy = (visH - ah) / 2 - (this.view.fill ? 0 : Math.max(0, (ROOM_H * this.S - visH) / 2));
		const free = this.view.fill || this.zoom > 1;
		// Камера не відʼїжджає за край кімнати.
		this.pan.x = free && aw > w ? Math.min(-cx, Math.max(w - aw - cx, this.pan.x)) : 0;
		this.pan.y = free && ah > visH ? Math.min(-cy, Math.max(visH - ah - cy, this.pan.y)) : 0;
		// Зсув теж кратний пікселю пристрою — арт не розмивається на DPR 1,5 і не «пливе» при наближенні.
		this.TX = Math.round((cx + this.pan.x) * this.DPR) / this.DPR;
		this.TY = Math.round((cy + this.pan.y) * this.DPR) / this.DPR;
	}

	/** Точка над головою мовця в CSS-пікселях усередині сцени — для баблів. */
	anchor(who: Speaker): P | null {
		if (who === 'gpt') {
			const r = this.input.gptFor;
			if (!r) return null;
			const p = this.gptPoint(r);
			return { x: this.TX + p.x * this.S, y: this.TY + (p.y - 10) * this.S };
		}
		const k: SpriteId = who === 'client' ? 'client' : who;
		if (doorVis(this.pos[k]) < 0.3) return null;
		const p = this.feet(k);
		return { x: this.TX + p.x * this.S, y: this.TY + (p.y - SPRITE_H - 6) * this.S };
	}

	/** Бадьорій команді він поступається: злий значок над словами «ви такі позитивні» казав би навпаки. */
	private get clientAngry() { return this.input.vibe !== 'fresh' && this.input.speaking.includes('client') && (this.input.clientMood ?? 0) < 60; }

	/** Клієнт ще йде від дверей до столу: говорити почне, коли стане. */
	get clientWalking(): boolean {
		const c = this.pos.client;
		return this.input.clientInOffice && (c.gx !== c.tx || c.gy !== c.ty);
	}

	/** Кого видно в кімнаті й де саме (CSS-пікселі), разом з підписом — щоб бабли нікого не затуляли. */
	people(): { who: SpriteId; box: Rect; tag?: Rect }[] {
		const out: { who: SpriteId; box: Rect; tag?: Rect }[] = [];
		const tags = this.tags();
		for (const who of Object.keys(this.pos) as SpriteId[]) {
			if (doorVis(this.pos[who]) < 0.3) continue;
			const p = this.feet(who), X = (x: number) => this.TX + x * this.S, Y = (y: number) => this.TY + y * this.S;
			out.push({ who, box: { l: X(p.x - 9), t: Y(p.y - SPRITE_H - 2 - (who === 'client' && this.clientAngry ? 13 : 0)), r: X(p.x + 9), b: Y(p.y + 2) }, tag: tags.find((t) => t.who === who)?.box });
		}
		return out;
	}

	/** Полотно арту з одним кадром для заданого стану (без анімації) — для поляроїдів меню. */
	static still(input: SceneInput, t = 1.3): HTMLCanvasElement {
		const cv = document.createElement('canvas');
		const o = new Office(cv, document.createElement('div'), { ...input, reducedMotion: true });
		o.destroy();
		o.t = t;
		o.draw();
		return o.art;
	}

	/** Предмет під курсором: кіт, кавоварка, коробка піци на столі, двері. */
	thing(x: number, y: number): Thing | null {
		const ax = (x - this.TX) / this.S, ay = (y - this.TY) / this.S;
		if (this.input.cat && !this.input.still) {
			const c = this.catBox();
			if (ax >= c.l && ax <= c.r && ay >= c.t && ay <= c.b) return 'cat';
		}
		const inBox = (pts: P[]) => ax >= Math.min(...pts.map((p) => p.x)) && ax <= Math.max(...pts.map((p) => p.x)) && ay >= Math.min(...pts.map((p) => p.y)) && ay <= Math.max(...pts.map((p) => p.y));
		if (inBox([at(6.5, 3.9, 34), at(7.9, 3.9, 34), at(7.9, 4.95, 0), at(6.5, 4.95, 0)])) return 'coffee';
		if (inBox([at(3.3, 4.05, 22), at(4.1, 4.05, 22), at(4.1, 4.85, 14), at(3.3, 4.85, 14)])) return 'pizza';
		if (inBox([wL(4.5, 0), wL(5.75, 0), wL(4.5, 52), wL(5.75, 52)])) return 'door';
		return null;
	}

	/** Точка на екрані (CSS-пікселі) для клітинки підлоги — щоб ставити поп-ап біля предмета. */
	screenOf(gx: number, gy: number, h = 0): P {
		const p = at(gx, gy, h);
		return { x: this.TX + p.x * this.S, y: this.TY + p.y * this.S };
	}

	/** Хто під пальцем/курсором (CSS-пікселі в межах сцени). */
	hit(x: number, y: number): SpriteId | null {
		const ax = (x - this.TX) / this.S, ay = (y - this.TY) / this.S;
		const order = (['strategist', 'copywriter', 'designer', 'client'] as SpriteId[]).sort((a, b) => this.pos[b].gx + this.pos[b].gy - (this.pos[a].gx + this.pos[a].gy));
		for (const k of order) {
			if ((k === 'client' && !this.input.clientInOffice) || doorVis(this.pos[k]) < 0.5) continue;
			const p = this.feet(k);
			if (ax >= p.x - 9 && ax <= p.x + 9 && ay >= p.y - SPRITE_H - 2 && ay <= p.y + 2) return k;
		}
		return null;
	}

	/** Сонні ледве переставляють ноги; на вихідний і в укриття всі йдуть як слід. */
	private pace(): number {
		if (this.input.alert) return 2.8;
		return this.input.vibe === 'tired' && !this.input.away ? 1.7 : 2.2;
	}

	private loop = (now: number) => {
		if (this.hidden) return;
		const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
		this.last = now;
		if (!this.input.reducedMotion) this.t += dt;
		for (const k of Object.keys(this.pos) as SpriteId[]) {
			const c = this.pos[k];
			if (c.wait) { c.wait = Math.max(0, c.wait - dt); continue; }
			// за дверима чекає, поки двері відчиняться: спершу двері, потім людина
			if (c.gx < 0.05 && c.tx >= 0 && this.door < 0.8) continue;
			// іде по шляху в обхід меблів: точка за точкою; залишок кроку переходить на наступний відрізок — без зупинки на поворотах
			let left = this.pace() * dt;
			while (left > 0) {
				const wp = c.path?.[0] ?? { gx: c.tx, gy: c.ty };
				const dx = wp.gx - c.gx, dy = wp.gy - c.gy;
				const d = Math.hypot(dx, dy);
				if (d > left) { c.gx += (dx / d) * left; c.gy += (dy / d) * left; c.walk = (c.walk ?? 0) + left; break; }
				c.gx = wp.gx; c.gy = wp.gy; c.walk = (c.walk ?? 0) + d; left -= d;
				if (!c.path?.length) break;
				c.path.shift();
				// клієнт на порозі зупиняється й оглядає кімнату, а команда — його
				if (c.enter) { c.enter = false; c.wait = 0.8; this.noticeAt = this.t; break; }
			}
		}
		if (this.input.cat) this.catLive(dt);
		// двері: відчиняються за 0,3 с, стоять ще 0,4 с після останнього, зачиняються за 0,45 с
		this.doorHold = this.doorWanted() ? 0.4 : Math.max(0, this.doorHold - dt);
		this.door = this.doorHold > 0 ? Math.min(1, this.door + dt / 0.3) : Math.max(0, this.door - dt / 0.45);
		this.draw();
		this.raf = requestAnimationFrame(this.loop);
	};

	/* ─────────── примітиви (у пікселях арту) ─────────── */
	private poly(pts: P[], fill: string) {
		const c = this.o;
		c.beginPath();
		c.moveTo(pts[0].x, pts[0].y);
		for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
		c.closePath();
		c.fillStyle = fill;
		c.fill();
	}
	private line(pts: P[], color: string, w = 1, close = false) {
		const c = this.o;
		c.beginPath();
		c.moveTo(pts[0].x, pts[0].y);
		for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
		if (close) c.closePath();
		c.strokeStyle = color;
		c.lineWidth = w;
		c.stroke();
	}
	/** Прямокутник, вирівняний по сітці пікселів. */
	private px(x: number, y: number, w: number, h: number, fill: string) { this.o.fillStyle = fill; this.o.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))); }
	private qL(d1: number, d2: number, h1: number, h2: number, f: string) { this.poly([wL(d1, h1), wL(d2, h1), wL(d2, h2), wL(d1, h2)], f); }
	private qR(d1: number, d2: number, h1: number, h2: number, f: string) { this.poly([wR(d1, h1), wR(d2, h1), wR(d2, h2), wR(d1, h2)], f); }
	private qF(x1: number, y1: number, x2: number, y2: number, f: string) { this.poly([s(x1, y1), s(x2, y1), s(x2, y2), s(x1, y2)], f); }
	private qH(x1: number, y1: number, x2: number, y2: number, h: number, f: string) { this.poly([at(x1, y1, h), at(x2, y1, h), at(x2, y2, h), at(x1, y2, h)], f); }
	private qFace(g1: number, g2: number, gy: number, h1: number, h2: number, f: string) { this.poly([at(g1, gy, h2), at(g2, gy, h2), at(g2, gy, h1), at(g1, gy, h1)], f); }
	/** Права (+gx) грань: від gy1 до gy2 на лінії gx. */
	private qSide(gx: number, gy1: number, gy2: number, h1: number, h2: number, f: string) { this.poly([at(gx, gy1, h2), at(gx, gy2, h2), at(gx, gy2, h1), at(gx, gy1, h1)], f); }

	/** Паралелепіпед від висоти z0 до z1 (стоїть на чомусь), з кантом і обводкою — для техніки на столах. */
	private boxAt(gx: number, gy: number, w: number, d: number, z0: number, z1: number, top: string, right: string, front: string, hi: string, ink: string) {
		this.qSide(gx + w, gy, gy + d, z0, z1, right);
		this.qFace(gx, gx + w, gy + d, z0, z1, front);
		this.qH(gx, gy, gx + w, gy + d, z1, top);
		this.line([at(gx, gy + d, z1), at(gx + w, gy + d, z1), at(gx + w, gy, z1)], hi);
		this.line([at(gx, gy, z1), at(gx + w, gy, z1), at(gx + w, gy, z0), at(gx + w, gy + d, z0), at(gx, gy + d, z0), at(gx, gy + d, z1)], ink, 1, true);
	}

	/** Паралелепіпед з темною обводкою силуету й світлим кантом верхньої грані — як у Stardew. */
	private box(gx: number, gy: number, w: number, d: number, h: number, top: string, right: string, left: string, outline = true) {
		const A = s(gx, gy), B = s(gx + w, gy), Cc = s(gx + w, gy + d), D = s(gx, gy + d);
		const up = (p: P) => ({ x: p.x, y: p.y - h });
		this.poly([up(B), up(Cc), Cc, B], right);
		this.poly([up(D), up(Cc), Cc, D], left);
		this.poly([up(A), up(B), up(Cc), up(D)], top);
		if (!outline) return;
		// волокно дерева на великих гранях і темніший низ граней (дизеринг)
		if (w > 0.6 && h > 6) {
			for (let k = 1; k < 4; k++) { const z = (h * k) / 4; this.line([{ x: D.x + 2, y: D.y - z }, { x: Cc.x - 2, y: Cc.y - z }].map((p, j) => ({ x: p.x, y: p.y + (j ? -0.5 : 0) })), 'rgba(70,40,20,.18)'); }
			this.poly([{ x: D.x, y: D.y - 3 }, { x: Cc.x, y: Cc.y - 3 }, Cc, D], this.dither('rgba(50,25,10,.3)') as unknown as string);
			this.poly([{ x: B.x, y: B.y - 3 }, { x: Cc.x, y: Cc.y - 3 }, Cc, B], this.dither('rgba(40,20,8,.3)') as unknown as string);
		}
		this.line([up(D), up(Cc), up(B)], 'rgba(255,240,210,.35)');
		this.line([up(Cc), Cc], 'rgba(0,0,0,.18)');
		this.line([up(A), up(B), B, Cc, D, up(D)], C.ink, 1, true);
	}

	/** Дизеринг: шаховий (density 2) або розріджений (4) візерунок кольору — переходи без градієнтів, як у піксель-арті. */
	private dithers = new Map<string, CanvasPattern>();
	private dither(color: string, density: 2 | 4 = 2): CanvasPattern {
		const key = `${color}:${density}`;
		let pat = this.dithers.get(key);
		if (!pat) {
			const c = document.createElement('canvas');
			c.width = c.height = density === 2 ? 2 : 4;
			const x = c.getContext('2d')!;
			x.fillStyle = color;
			if (density === 2) { x.fillRect(0, 0, 1, 1); x.fillRect(1, 1, 1, 1); }
			else { x.fillRect(0, 0, 1, 1); x.fillRect(2, 2, 1, 1); }
			pat = this.o.createPattern(c, 'repeat')!;
			this.dithers.set(key, pat);
		}
		return pat;
	}

	/** Тінь під предметом: щільна серцевина й розсипаний дизеринг по краю. */
	private shadowUnder(gx: number, gy: number, w: number, d: number, a = 0.22) {
		const q = (m: number) => [s(gx + 0.08 - m, gy + 0.08 - m), s(gx + w + 0.12 + m, gy + 0.08 - m), s(gx + w + 0.12 + m, gy + d + 0.14 + m), s(gx + 0.08 - m, gy + d + 0.14 + m)];
		this.poly(q(0.08), this.dither(`rgba(60,30,15,${a * 0.9})`, 4) as unknown as string);
		this.poly(q(0.03), this.dither(`rgba(60,30,15,${a})`) as unknown as string);
		this.poly(q(-0.02), `rgba(60,30,15,${a * 0.8})`);
	}

	/* ─────────── кадр ─────────── */
	private bg: HTMLCanvasElement | null = null;
	private draw() {
		const o = this.o;
		o.setTransform(1, 0, 0, 1, 0, 0);
		o.clearRect(0, 0, SCENE_W, SCENE_H);
		o.imageSmoothingEnabled = false;

		const night = this.night();
		// Стіни й підлога не змінюються: малюємо раз у запасне полотно, далі тільки копіюємо (≈1,5 тис. викликів менше на кадр).
		if (!this.bg) {
			this.bg = document.createElement('canvas');
			this.bg.width = SCENE_W;
			this.bg.height = SCENE_H;
			const keep = this.o;
			this.o = this.bg.getContext('2d')!;
			this.shadow();
			// панелі, карниз і смуги шпалер малюються кроками й вилазили за край стіни
			this.o.save();
			this.inRoom();
			this.walls();
			this.floor();
			this.o.restore();
			this.o = keep;
		}
		o.drawImage(this.bg, 0, 0);
		if (night < 0.6 && (this.input.sky === 'clear' || this.input.sky === 'clouds')) this.sunBeam(1 - night);
		this.windowView();
		this.decor();
		this.garland(night);
		this.objects();
		this.pendant(night);
		if (night > 0 || this.dark) this.nightTint(night);
		if (this.input.still?.party) this.confetti();
		this.grade(night);

		const c = this.ctx;
		c.setTransform(1, 0, 0, 1, 0, 0);
		c.clearRect(0, 0, this.canvas.width, this.canvas.height);
		c.imageSmoothingEnabled = false;
		c.drawImage(this.art, this.TX * this.DPR, this.TY * this.DPR, SCENE_W * this.S * this.DPR, SCENE_H * this.S * this.DPR);
		this.labels();
	}

	private night(): number {
		const h = this.input.hour;
		if (h >= 8 && h < 18) return 0;
		if (h >= 22 || h < 5) return 1;
		if (h >= 18) return (h - 18) / 4;
		return 1 - (h - 5) / 3;
	}

	private shadow() {
		const f = s(GW, GH), l = s(0, GH), r = s(GW, 0);
		this.poly([{ x: l.x - 2, y: l.y + 4 }, { x: f.x, y: f.y + 7 }, { x: r.x + 2, y: r.y + 4 }, { x: f.x, y: f.y + 2 }], 'rgba(0,0,0,.25)');
	}

	/* ─────────── стіни ─────────── */
	private walls() {
		const WS = 26; // висота панелей
		// шпалери з вертикальною смугою й дрібним візерунком
		this.qL(0, GH, WS, WH, C.wallL);
		for (let d = 0; d < GH; d += 0.5) this.qL(d + 0.18, d + 0.32, WS, WH - 6, C.wallLs);
		// дрібний візерунок-ромбик шпалер
		for (let d = 0.09; d < GH; d += 0.5) for (let h = WS + 6; h < WH - 8; h += 9) { const p = wL(d + ((h / 9) % 2) * 0.25, h); this.px(p.x, p.y - 1, 1, 1, C.wallLdot); this.px(p.x - 1, p.y, 3, 1, C.wallLdot); this.px(p.x, p.y + 1, 1, 1, C.wallLdot); }
		this.qR(0, GW, WS, WH, C.wallR);
		for (let d = 0; d < GW; d += 0.5) this.qR(d + 0.18, d + 0.32, WS, WH - 6, C.wallRs);
		for (let d = 0.09; d < GW; d += 0.5) for (let h = WS + 6; h < WH - 8; h += 9) { const p = wR(d + ((h / 9) % 2) * 0.25, h); this.px(p.x, p.y - 1, 1, 1, C.wallRdot); this.px(p.x - 1, p.y, 3, 1, C.wallRdot); this.px(p.x, p.y + 1, 1, 1, C.wallRdot); }
		// під стелею стіна темнішає дизерингом, права стіна в тіні сильніше
		this.qL(0, GH, WH - 16, WH - 5, this.dither('rgba(120,70,30,.18)', 4) as unknown as string);
		this.qL(0, GH, WH - 10, WH - 5, this.dither('rgba(120,70,30,.2)') as unknown as string);
		this.qR(0, GW, WH - 18, WH - 5, this.dither('rgba(110,60,25,.2)', 4) as unknown as string);
		this.qR(0, GW, WH - 11, WH - 5, this.dither('rgba(110,60,25,.24)') as unknown as string);
		// дерев'яні панелі
		this.qL(0, GH, 0, WS, C.panel);
		this.qR(0, GW, 0, WS, C.panelDk);
		// панелі з фаскою: світла грань угорі, темна знизу, волокно всередині
		for (let d = 0.12; d < GH - 0.2; d += 0.75) {
			this.qL(d, d + 0.6, 4, WS - 6, C.panelDk); this.qL(d + 0.04, d + 0.6, 5, WS - 7, C.panel);
			this.qL(d + 0.04, d + 0.6, WS - 8, WS - 7, C.panelLt); this.qL(d + 0.04, d + 0.6, 5, 6, '#6a4228');
			for (let k = 0; k < 3; k++) this.qL(d + 0.1 + k * 0.15, d + 0.18 + k * 0.15, 8 + k * 3, 9 + k * 3, 'rgba(90,55,30,.45)');
		}
		for (let d = 0.12; d < GW - 0.2; d += 0.75) {
			this.qR(d, d + 0.6, 4, WS - 6, '#6a4228'); this.qR(d, d + 0.56, 5, WS - 7, C.panelDk);
			this.qR(d, d + 0.56, WS - 8, WS - 7, C.panel); this.qR(d, d + 0.56, 5, 6, '#5a3620');
			for (let k = 0; k < 3; k++) this.qR(d + 0.08 + k * 0.15, d + 0.16 + k * 0.15, 8 + k * 3, 9 + k * 3, 'rgba(60,35,18,.45)');
		}
		this.qL(0, GH, WS - 3, WS, C.rail); this.qR(0, GW, WS - 3, WS, C.panelLt);
		this.qL(0, GH, 0, 3, C.woodDkr); this.qR(0, GW, 0, 3, C.woodDkr);
		// карниз під стелею
		this.qL(0, GH, WH - 5, WH, C.crownLt); this.qR(0, GW, WH - 5, WH, C.crown);
		this.qL(0, GH, WH - 6, WH - 5, 'rgba(80,45,20,.35)'); this.qR(0, GW, WH - 6, WH - 5, 'rgba(80,45,20,.35)');
		// кут і обводка
		const a = wL(0, 0), b = wL(0, WH);
		this.line([a, b], 'rgba(90,50,25,.45)');
		this.line([wL(GH, 0), wL(GH, WH), wL(0, WH), wR(GW, WH), wR(GW, 0)], C.ink);
	}

	/* ─────────── підлога: дошки ─────────── */
	private floor() {
		const rows = GH * 3; // три дошки на тайл
		for (let r = 0; r < rows; r++) {
			const y1 = r / 3, y2 = (r + 1) / 3;
			let x = -(hash(r, 7) * 1.4);
			let i = 0;
			while (x < GW) {
				const len = 1.4 + hash(r, i + 31) * 1.2;
				const a = Math.max(0, x), b = Math.min(GW, x + len);
				if (b > a) {
					this.qF(a, y1, b, y2, C.plank[Math.floor(hash(r * 13 + i, 3) * C.plank.length)]);
					// світлий кант зверху й тінь знизу дошки
					this.line([s(a, y1 + 0.02), s(b, y1 + 0.02)], 'rgba(255,225,170,.28)');
					this.qF(a, y2 - 0.05, b, y2, this.dither('rgba(110,60,25,.35)') as unknown as string);
					// волокна: довгі світлі й темні штрихи вздовж дошки
					for (let k = 0; k < 4; k++) {
						const gx = a + hash(r, i * 7 + k) * (b - a), gy = y1 + 0.08 + hash(i, r * 3 + k) * 0.17;
						const len = 0.15 + hash(k, r + i) * 0.3;
						this.line([s(gx, gy), s(Math.min(b, gx + len), gy)], k % 2 ? C.plankGrain : 'rgba(255,220,160,.25)');
					}
					// сучок
					if (hash(r * 5 + i, 17) > 0.86) { const kp = s(a + (b - a) * 0.5, (y1 + y2) / 2); this.px(kp.x - 1, kp.y, 3, 1, C.plankLine); this.px(kp.x, kp.y - 1, 1, 1, C.plankGrain); }
					// шов між дошками
					if (b < GW) this.line([s(b, y1), s(b, y2)], C.plankLine);
				}
				x += len;
				i++;
			}
			this.line([s(0, y2), s(GW, y2)], 'rgba(120,70,35,.55)');
		}
		// тінь уздовж стін: суцільна біля плінтуса, далі дизеринг, що розсіюється
		this.poly([s(0, 0), s(GW, 0), s(GW, 0.16), s(0.16, 0.16)], 'rgba(60,30,10,.22)');
		this.poly([s(0, 0), s(0.16, 0.16), s(0.16, GH), s(0, GH)], 'rgba(60,30,10,.18)');
		this.poly([s(0.16, 0.16), s(GW, 0.16), s(GW, 0.4), s(0.4, 0.4)], this.dither('rgba(60,30,10,.22)') as unknown as string);
		this.poly([s(0.16, 0.16), s(0.4, 0.4), s(0.4, GH), s(0.16, GH)], this.dither('rgba(60,30,10,.18)') as unknown as string);
		this.poly([s(0.4, 0.4), s(GW, 0.4), s(GW, 0.7), s(0.7, 0.7)], this.dither('rgba(60,30,10,.16)', 4) as unknown as string);
		this.poly([s(0.4, 0.4), s(0.7, 0.7), s(0.7, GH), s(0.4, GH)], this.dither('rgba(60,30,10,.14)', 4) as unknown as string);
		this.line([s(0, GH), s(GW, GH), s(GW, 0)], C.ink);
	}

	private sunBeam(k: number) {
		const a = (this.input.sky === 'clouds' ? 0.16 : 0.32) * k;
		const g = this.o.createLinearGradient(wR(2.3, 50).x, wR(2.3, 50).y, s(3, 3.1).x, s(3, 3.1).y);
		g.addColorStop(0, `rgba(255,226,150,${a * 1.4})`);
		g.addColorStop(1, 'rgba(255,226,150,0)');
		// Промінь — від рами вікна (d 1.15…3.45, висота 30…68) до плями на підлозі тієї ж ширини:
		// низ вікна світить ближче до стіни, верх — далі; сонце трохи збоку, тож пляма зсунута по gy.
		const d1 = 1.0, d2 = 3.6, h1 = 30, h2 = 68;
		const near = (d: number) => s(d + 0.3, 1.35), far = (d: number) => s(d + 0.7, 3.1);
		this.poly([wR(d2, h2), wR(d1, h2), wR(d1, h1), near(d1), far(d1), far(d2)], g as unknown as string);
		this.poly([near(d1), near(d2), far(d2), far(d1)], `rgba(255,214,130,${a})`);
		// пилинки в промені
		for (let i = 0; i < 9; i++) {
			const ph = (this.t * 0.05 + i * 0.13) % 1;
			const p = s(1.6 + (i % 4) * 0.5, 0.6 + ph * 3.2 + Math.sin(this.t + i) * 0.1);
			this.px(p.x, p.y - 20 - i * 3 + Math.sin(this.t * 0.8 + i) * 2, 1, 1, `rgba(255,245,200,${0.7 * k})`);
		}
	}

	/** Вікно: година доби й погода, глибокі відкоси, підвіконня з вазонами, штори зі складками. */
	/**
	 * Місто з високого поверху: дальній план у серпанку, ближчі дахи нижче горизонту, телевежа.
	 * Усе малюється в площині стіни (wL/qL), тож будинки скошуються разом з ізометрією вікна.
	 */
	private cityView(d1: number, d2: number, h1: number, n: number) {
		const night = n > 0.5;
		const far = night ? '#2a3352' : '#a3b6c9', farTop = night ? '#323c60' : '#b9c9d8';
		const near = night ? '#1a2036' : '#6f8499', nearTop = night ? '#232a44' : '#8297ab', nearSide = night ? '#141a2c' : '#5d7186';
		// серпанок над горизонтом
		if (!night) this.qR(d1, d2, h1 + 10, h1 + 16, 'rgba(255,240,220,.25)');
		// дальній план
		let d = d1, i = 0;
		while (d < d2) {
			const w = 0.1 + hash(i, 41) * 0.14, top = h1 + 11 + Math.floor(hash(i, 42) * 11);
			this.qR(d, d + w, h1, top, far);
			this.qR(d, d + w, top - 1, top, farTop);
			d += w + 0.01; i++;
		}
		// телевежа на горизонті
		const tw = d1 + (d2 - d1) * 0.72;
		this.qR(tw, tw + 0.02, h1, h1 + 30, night ? '#3a4466' : '#8a9db2');
		this.qR(tw - 0.04, tw + 0.06, h1 + 20, h1 + 22, night ? '#3a4466' : '#8a9db2');
		if (night && Math.sin(this.t * 3) > 0) { const p = wR(tw + 0.01, h1 + 31); this.px(p.x, p.y, 1, 1, '#ff5a4a'); }
		// ближній план: дахи нижче за горизонт, вікна рядами
		d = d1; i = 0;
		while (d < d2) {
			const w = 0.18 + hash(i, 51) * 0.2, top = h1 + 3 + Math.floor(hash(i, 52) * 9);
			this.qR(d, d + w, h1, top, near);
			this.qR(d, d + 0.03, h1, top, nearSide);
			this.qR(d, d + w, top - 1, top, nearTop);
			for (let y = h1 + 2; y < top - 2; y += 3)
				for (let x = d + 0.05; x < d + w - 0.03; x += 0.07) {
					// відключення — у всьому районі: вікна навпроти теж темні
					const lit = !this.input.blackout && hash(Math.round(x * 100), y + i * 7) > (night ? 0.45 : 0.7);
					const p = wR(x, y);
					this.px(p.x, p.y - 1, 1, 1, night ? (lit ? '#ffd27a' : '#2a3150') : lit ? '#c8d8e6' : '#5a6e82');
				}
			// антена на даху
			if (hash(i, 53) > 0.6) { const p = wR(d + w / 2, top); this.px(p.x, p.y - 3, 1, 3, nearSide); }
			d += w + 0.02; i++;
		}
	}

	private windowView() {
		// вікно на правій стіні над столами: вид на місто з високого поверху
		const d1 = 1.0, d2 = 3.6, h1 = 30, h2 = 68;
		const o = this.o;
		this.qR(d1 - 0.2, d2 + 0.2, h1 - 4, h2 + 4, C.woodDk);
		this.qR(d1 - 0.14, d2 + 0.14, h1 - 3, h2 + 3, C.wood);
		o.save();
		o.beginPath();
		const w = [wR(d1, h1), wR(d2, h1), wR(d2, h2), wR(d1, h2)];
		o.moveTo(w[0].x, w[0].y); for (const p of w.slice(1)) o.lineTo(p.x, p.y); o.closePath(); o.clip();

		const [top, bottom] = this.skyColors();
		this.qR(d1, d2, h1, h2, top);
		this.qR(d1, d2, h1, h1 + 14, bottom);
		const sky = this.input.sky, n = this.night(), t = this.t;
		if (n > 0.5 && (sky === 'clear' || sky === 'clouds')) {
			for (let i = 0; i < 14; i++) {
				const p = wR(d1 + ((i * 0.37) % 1) * (d2 - d1), h1 + 18 + ((i * 7.3) % 18));
				if ((Math.sin(t * 2 + i) + 1) / 2 > 0.25) this.px(p.x, p.y, 1, 1, '#fff6d0');
			}
			const m = wR(d2 - 0.55, h2 - 9);
			this.px(m.x - 3, m.y - 3, 6, 6, '#f4ecc8'); this.px(m.x - 1, m.y - 3, 4, 4, top);
		} else if (n < 0.5 && sky === 'clear') {
			const sp = wR(d2 - 0.5, h2 - 10);
			this.px(sp.x - 3, sp.y - 3, 6, 6, '#ffe39a'); this.px(sp.x - 2, sp.y - 2, 4, 4, '#fff3c4');
		}
		this.cityView(d1, d2, h1, n);
		const clouds = sky === 'clear' ? 2 : sky === 'fog' ? 0 : 5;
		const cc = n > 0.5 ? 'rgba(170,180,210,.55)' : sky === 'storm' || sky === 'rain' ? 'rgba(200,205,215,.95)' : '#ffffff';
		for (let i = 0; i < clouds; i++) {
			const dd = d1 + ((t * 0.035 * (1 + i * 0.25) + i * 0.31) % 1) * (d2 - d1);
			const hh = h1 + 22 + ((i * 9) % 14);
			this.qR(dd, dd + 0.55, hh, hh + 4, cc);
			this.qR(dd + 0.15, dd + 0.45, hh + 4, hh + 7, cc);
		}
		if (sky === 'rain' || sky === 'storm') {
			for (let i = 0; i < 30; i++) {
				const p = wR(d1 + ((i * 0.173) % 1) * (d2 - d1), h2 - ((t * 70 + i * 13) % (h2 - h1)));
				this.px(p.x, p.y, 1, 3, 'rgba(190,215,240,.85)');
			}
			if (sky === 'storm' && Math.sin(t * 0.9) > 0.985) this.qR(d1, d2, h1, h2, 'rgba(255,255,255,.6)');
		}
		if (sky === 'snow') for (let i = 0; i < 24; i++) { const p = wR(d1 + ((i * 0.211) % 1) * (d2 - d1), h2 - ((t * 10 + i * 11) % (h2 - h1))); this.px(p.x, p.y, 1, 1, '#ffffff'); }
		if (sky === 'fog') this.qR(d1, d2, h1, h2, 'rgba(230,230,235,.55)');
		// відблиск на склі
		this.poly([wR(d1 + 0.2, h2), wR(d1 + 0.45, h2), wR(d1 + 0.15, h1 + 8), wR(d1 + 0.05, h1 + 8)], 'rgba(255,255,255,.18)');
		o.restore();
		// рама й імпости
		this.qR(d1, d2, 48.5, 50, C.woodLt);
		this.qR(2.25, 2.35, h1, h2, C.woodLt);
		this.line([wR(d1, h1), wR(d2, h1), wR(d2, h2), wR(d1, h2)], C.ink, 1, true);
		// підвіконня з вазончиками
		this.qR(d1 - 0.35, d2 + 0.35, h1 - 7, h1 - 3, C.woodLt);
		this.qR(d1 - 0.35, d2 + 0.35, h1 - 8, h1 - 7, C.woodDkr);
		for (const [dd, col] of [[1.55, C.leaf], [2.95, C.leafLt]] as const) {
			const p = wR(dd, h1 - 3);
			this.px(p.x - 3, p.y - 4, 6, 4, C.pot); this.px(p.x - 3, p.y - 4, 6, 1, C.potLt);
			this.px(p.x - 3, p.y - 8, 2, 4, col); this.px(p.x, p.y - 10, 2, 6, C.leafDk); this.px(p.x + 2, p.y - 8, 2, 4, col);
		}
		// штори зі складками
		for (const [a, b] of [[d1 - 0.42, d1 + 0.1], [d2 - 0.1, d2 + 0.42]]) {
			this.qR(a, b, h1 - 3, h2 + 9, '#e89aac');
			for (let k = a + 0.07; k < b; k += 0.13) this.qR(k, k + 0.05, h1 - 3, h2 + 9, '#c97488');
			this.line([wR(a, h1 - 3), wR(b, h1 - 3)], '#a85a6e');
		}
		this.qR(d1 - 0.6, d2 + 0.6, h2 + 9, h2 + 11, C.woodDkr);
		for (const dd of [d1 - 0.6, d2 + 0.6]) { const p = wR(dd, h2 + 10); this.px(p.x - 1, p.y - 1, 2, 2, C.brass); }
	}

	private skyColors(): [string, string] {
		const h = this.input.hour, sky = this.input.sky;
		const grey = sky === 'rain' || sky === 'storm' || sky === 'fog';
		if (h >= 22 || h < 5) return ['#1b2340', '#2b3766'];
		if (h < 8) return grey ? ['#8a8fa8', '#b0a8b8'] : ['#f2a47a', '#fbd59e'];
		if (h < 18) return grey ? ['#9aa6b4', '#b8c2cc'] : ['#86c8f0', '#c4e8fa'];
		return grey ? ['#6f7088', '#8f8aa0'] : ['#b874b0', '#f2a47a'];
	}

	/** Гірлянда під карнизом: теплі лампочки, вночі світяться ореолом. */
	private garland(night: number) {
		const bulbs: P[] = [];
		const sag = (f: (d: number, h: number) => P, from: number, to: number) => {
			for (let seg = from; seg < to; seg += 1) {
				const pts: P[] = [];
				for (let k = 0; k <= 6; k++) { const u = k / 6; pts.push(f(seg + u, WH - 9 - Math.sin(u * Math.PI) * 4)); }
				this.line(pts, '#3a2a20');
				for (const u of [0.25, 0.5, 0.75]) if (seg + u < to - 0.1) bulbs.push(f(seg + u, WH - 10 - Math.sin(u * Math.PI) * 4));
			}
		};
		this.o.save();
		this.inRoom();
		sag(wL, 0, GH);
		sag(wR, 0, GW);
		this.o.restore();
		bulbs.forEach((p, i) => {
			const col = C.bulb[i % C.bulb.length];
			const on = this.dark ? 0.35 : night > 0.2 ? 1 : 0.55;
			const blink = 0.75 + 0.25 * Math.sin(this.t * 2 + i * 1.3);
			if (night > 0.2 && !this.dark) {
				const g = this.o.createRadialGradient(p.x, p.y + 2, 0, p.x, p.y + 2, 7);
				g.addColorStop(0, col.replace('#', '#') + 'aa');
				g.addColorStop(1, col + '00');
				this.o.fillStyle = g;
				this.o.globalAlpha = night * blink;
				this.o.fillRect(p.x - 7, p.y - 5, 14, 14);
				this.o.globalAlpha = 1;
			}
			this.o.globalAlpha = on;
			this.px(p.x - 1, p.y, 2, 3, col);
			this.o.globalAlpha = 1;
			this.px(p.x - 1, p.y - 1, 2, 1, '#3a2a20');
		});
	}

	/**
	 * Нічне освітлення як карта світла: кімнату вкриває темрява, а лампи й екрани «вирізають» у ній плями —
	 * тож світло лягає на стіл, підлогу, стіни й людей поруч, а не лише світиться навколо джерела.
	 * Межі плям квантуються на кілька кроків, щоб світло було піксельним, як у Stardew.
	 */
	private lightCanvas: HTMLCanvasElement | null = null;
	private nightTint(k: number) {
		const dark = this.dark, up = this.up, lamp = lampAt(up);
		if (!this.lightCanvas) {
			this.lightCanvas = document.createElement('canvas');
			this.lightCanvas.width = SCENE_W;
			this.lightCanvas.height = SCENE_H;
		}
		const lc = this.lightCanvas;
		const l = lc.getContext('2d')!;
		l.clearRect(0, 0, SCENE_W, SCENE_H);
		// темрява тільки в межах кімнати
		l.beginPath();
		const room = this.room();
		l.moveTo(room[0].x, room[0].y);
		for (const p of room.slice(1)) l.lineTo(p.x, p.y);
		l.closePath();
		// без світла вдень сутінки в кутках, а біля вікна видно; вночі — трохи темніше, ніж з лампами
		l.fillStyle = dark ? `rgba(20,24,48,${0.52 + 0.22 * k})` : `rgba(18,12,44,${0.72 * k})`;
		l.fill();
		// світло вирізає темряву: східці 100% → 70% → 40% → 15%, сплюснуті по-ізометричному
		l.globalCompositeOperation = 'destination-out';
		const hole = (p: P, rad: number, power: number) => {
			for (const [f, a] of [[1, 0.15], [0.75, 0.4], [0.5, 0.7], [0.28, 1]] as const) {
				l.fillStyle = `rgba(0,0,0,${a * power})`;
				l.beginPath();
				l.ellipse(p.x, p.y, rad * f, rad * f * 0.6, 0, 0, Math.PI * 2);
				l.fill();
			}
		};
		if (dark) {
			// лише вікно: вдень — широка пляма денного світла, вночі — місяць
			const day = 1 - k;
			hole(at(2.3, 0.2, 48), 74, 0.35 + 0.65 * day);
			hole(at(2.7, 1.9, 0), 120, 0.3 + 0.6 * day);
			hole(at(3.3, 2.9, 0), 70, 0.15 + 0.35 * day);
		} else {
			hole(at(3.4, 4.4, 0), 110, 1);
			hole(at(3.4, 4.4, 15), 60, 0.8);
			hole(at(lamp.gx + 0.15, lamp.gy + 0.15, 10), 80, 0.9);
			if (up.includes('plants')) hole(at(LAMP2.gx + 0.1, LAMP2.gy + 0.4, 14), 78, 0.9);
			for (const r of ROLES) { const d = DESKS[r]; hole(at(d.gx + 0.8, d.gy + 1.1, DESK_H), 42, 0.55); }
			hole(at(6.9, 4.4, 20), 34, 0.4);
			hole(at(2.3, 0.4, 50), 40, 0.25); // місячне світло з вікна
		}
		l.globalCompositeOperation = 'source-over';
		this.o.drawImage(lc, 0, 0);
		if (dark) return;
		// теплий відтінок біля ламп і холодний біля екранів
		const o = this.o;
		o.globalCompositeOperation = 'lighter';
		const glow = (p: P, rad: number, a: number, rgb = '255,170,80') => {
			const g = o.createRadialGradient(p.x, p.y, 1, p.x, p.y, rad);
			g.addColorStop(0, `rgba(${rgb},${a * k})`);
			g.addColorStop(0.5, `rgba(${rgb},${a * k * 0.35})`);
			g.addColorStop(1, `rgba(${rgb},0)`);
			o.fillStyle = g;
			o.fillRect(p.x - rad, p.y - rad, rad * 2, rad * 2);
		};
		glow(at(3.4, 4.4, 15), 80, 0.3);
		glow(at(3.4, 4.4, 36), 20, 0.45, '255,210,140');
		glow(at(lamp.gx, lamp.gy, 34), 55, 0.35);
		if (up.includes('plants')) glow(at(LAMP2.gx, LAMP2.gy, 34), 50, 0.32);
		for (const r of ROLES) { const d = DESKS[r]; glow(at(d.gx + 0.7, d.gy + 0.3, DESK_H + 6), 22, 0.3, '120,230,190'); }
		glow(at(6.8, 4.3, 30), 22, 0.18, '255,190,120');
		o.globalCompositeOperation = 'source-over';
	}

	/** Лампа-абажур над столом переговорів: світиться вечорами. */
	private pendant(night: number) {
		const p = at(3.4, 4.4, 38);
		this.px(p.x, p.y - 48, 1, 41, '#3a2a20');
		this.poly([{ x: p.x - 9, y: p.y }, { x: p.x + 9, y: p.y }, { x: p.x + 4, y: p.y - 7 }, { x: p.x - 4, y: p.y - 7 }], '#2f5a4a');
		this.poly([{ x: p.x - 9, y: p.y }, { x: p.x + 9, y: p.y }, { x: p.x + 7, y: p.y - 2 }, { x: p.x - 7, y: p.y - 2 }], '#3f7a64');
		this.line([{ x: p.x - 9, y: p.y }, { x: p.x + 9, y: p.y }, { x: p.x + 4, y: p.y - 7 }, { x: p.x - 4, y: p.y - 7 }], C.ink, 1, true);
		this.px(p.x - 3, p.y + 1, 7, 2, this.dark ? '#8d8672' : night > 0.2 ? '#ffe7a8' : '#d8c08a');
	}

	private inRoom() {
		const o = this.o, r = this.room();
		o.beginPath();
		o.moveTo(r[0].x, r[0].y);
		for (const p of r.slice(1)) o.lineTo(p.x, p.y);
		o.closePath();
		o.clip();
	}

	/** Теплий колірний тон Stardew і мʼяка віньєтка. */
	private room(): P[] {
		const f = s(GW, GH), l = s(0, GH), r = s(GW, 0);
		return [{ x: l.x, y: l.y - WH }, { x: OX, y: OY - WH }, { x: r.x, y: r.y - WH }, r, f, l];
	}

	private grade(night: number) {
		this.poly(this.room(), `rgba(255,170,90,${0.05 * (1 - night)})`);
	}

	/* ─────────── настінне ─────────── */
	private decor() {
		// двері: полотно на петлях (gy 4,6) плавно відчиняється всередину кімнати й так само зачиняється
		const dk = this.door, ang = dk * dk * (3 - 2 * dk) * (Math.PI / 2);
		this.qL(4.5, 5.75, 0, 52, C.doorDk);
		if (dk > 0) {
			this.qL(4.6, 5.65, 0, 49, '#1c140e');
			this.qL(4.6, 5.65, 0, 6, `rgba(255,220,150,${0.25 * dk})`);
		}
		const ex = 0.85 * Math.sin(ang), ey = 4.6 + 1.05 * Math.cos(ang);
		const L = (u: number, h: number) => at(ex * u, 4.6 + (ey - 4.6) * u, h);
		const leaf = (u1: number, u2: number, h1: number, h2: number, f: string) => this.poly([L(u1, h1), L(u2, h1), L(u2, h2), L(u1, h2)], f);
		leaf(0, 1, 0, 49, C.door);
		leaf(0.143, 0.457, 28, 44, C.doorDk); leaf(0.552, 0.857, 28, 44, C.doorDk);
		leaf(0.143, 0.457, 6, 24, C.doorDk); leaf(0.552, 0.857, 6, 24, C.doorDk);
		leaf(0.181, 0.419, 29, 43, C.doorLt); leaf(0.59, 0.819, 29, 43, C.doorLt);
		const kn = L(0.905, 24); this.px(kn.x - 1, kn.y - 1, 2, 2, C.brass);
		if (dk > 0) this.line([L(0, 0), L(1, 0), L(1, 49), L(0, 49)], C.ink, 1, true);
		this.line([wL(4.5, 0), wL(4.5, 52), wL(5.75, 52), wL(5.75, 0)], C.ink);
		// коркова дошка: чотири слоти пакета + нотатки, графіки й скетчі, що зʼявляються з прогресом брифу
		const b1 = 0.45, b2 = 3.2, bh1 = 31, bh2 = 70;
		this.qL(b1 - 0.16, b2 + 0.16, bh1 - 3, bh2 + 3, C.woodDk);
		this.qL(b1, b2, bh1, bh2, C.cork);
		for (let i = 0; i < 60; i++) { const p = wL(b1 + hash(i, 1) * (b2 - b1), bh1 + hash(i, 2) * (bh2 - bh1)); this.px(p.x, p.y, 1, 1, C.corkDk); }
		this.line([wL(b1 - 0.16, bh1 - 3), wL(b2 + 0.16, bh1 - 3), wL(b2 + 0.16, bh2 + 3), wL(b1 - 0.16, bh2 + 3)], C.ink, 1, true);
		this.boardNotes(this.input.board.notes ?? 0);
		const slots: [keyof SceneInput['board'], number, number, number, number, string][] = [
			['positioning', 0.58, 1.42, 57, 67, '#ffe9a8'],
			['name', 1.55, 2.39, 57, 67, '#cfe6ff'],
			['slogan', 0.58, 1.42, 44, 54, '#ffd0d8'],
			['logo', 1.55, 2.39, 44, 54, '#d8f2c8']
		];
		for (const [k, d1, d2, h1, h2, col] of slots) {
			if (this.input.board[k]) {
				this.qL(d1 + 0.05, d2 + 0.05, h1 - 1, h2 - 1, 'rgba(60,30,10,.25)');
				this.qL(d1, d2, h1, h2, col);
				if (k === 'logo' && this.input.logo) {
					const pa = this.input.logo.palette;
					this.qL(d1 + 0.27, d2 - 0.27, h1 + 2, h2 - 2, pa.a);
					this.qL(d1 + 0.38, d2 - 0.38, h1 + 4, h2 - 4, pa.b);
				} else for (let i = 0; i < 3; i++) this.qL(d1 + 0.1, d2 - 0.15 - (i % 2) * 0.25, h2 - 4 - i * 2.5, h2 - 3 - i * 2.5, 'rgba(70,50,40,.55)');
				const pin = wL((d1 + d2) / 2, h2 - 1); this.px(pin.x - 1, pin.y - 1, 2, 2, '#d8433a');
			} else {
				for (let i = 0; i < 8; i++) { const u = i / 8; for (const hh of [h1, h2]) { const q = wL(d1 + u * (d2 - d1), hh); this.px(q.x, q.y, 1, 1, 'rgba(255,255,255,.45)'); } }
			}
		}
		this.shelf(5.0, 7.45, 32, 3);
		this.flag(5.2, 6.7, 70, this.t);
		this.poster(6.9, 7.48, 46, 68);
		// годинник
		const cc = wR(4.7, 66);
		this.px(cc.x - 5, cc.y - 5, 10, 10, C.woodDkr); this.px(cc.x - 4, cc.y - 4, 8, 8, '#fff7e4');
		this.px(cc.x - 5, cc.y - 2, 1, 4, C.woodDkr); this.px(cc.x + 4, cc.y - 2, 1, 4, C.woodDkr);
		const hr = (this.input.hour % 12) / 12 * Math.PI * 2, mn = (this.input.hour % 1) * Math.PI * 2;
		this.line([cc, { x: cc.x + Math.sin(mn) * 3.5, y: cc.y - Math.cos(mn) * 3.5 }], '#3a2a20');
		this.line([cc, { x: cc.x + Math.sin(hr) * 2.2, y: cc.y - Math.cos(hr) * 2.2 }], '#c8463a');
		this.patron(3.4, 4.3, 38, 68);
		if (this.up.includes('plants')) {
			this.hangingPlant(wR(4.22, 60), 26);
		}
	}

	/** Прапор України: повішений за два кути, провисає й хвилюється, не рівний прямокутник. */
	private flag(d1: number, d2: number, top: number, t: number) {
		const steps = 40, band = 8;
		for (let i = 0; i < steps; i++) {
			const u = i / steps, u2 = (i + 1) / steps;
			const dd = d1 + u * (d2 - d1), dd2 = d1 + u2 * (d2 - d1);
			const sag = Math.sin(u * Math.PI) * 2.5;
			// висить нерухомо: провисає між кріпленнями, складки статичні
			const wave = Math.sin(u * Math.PI * 3) * 0.6;
			const y0 = top - sag + wave;
			const shade = Math.cos(u * Math.PI * 3);
			void t;
			const blue = shade > 0.35 ? '#2a6ccc' : shade < -0.35 ? '#003f8a' : '#0057b7';
			const yel = shade > 0.35 ? '#ffe34d' : shade < -0.35 ? '#e0b800' : '#ffd700';
			this.qR(dd, dd2 + 0.004, y0 - band, y0, blue);
			this.qR(dd, dd2 + 0.004, y0 - band * 2 - Math.max(0, -wave * 0.4), y0 - band, yel);
		}
		for (const dd of [d1, d2]) { const p = wR(dd, top); this.px(p.x - 1, p.y - 1, 2, 2, '#9aa1ab'); }
		this.line([wR(d1, top), wR(d2, top)], 'rgba(40,20,10,.25)');
	}

	/** Абстрактний плакат на скотчі. */
	/** Нотатки на дошці: стікери, стовпчики, лінійний графік, скетчі й нитка між ними — з кожним кроком більше. */
	private boardNotes(n: number) {
		const SPOTS_N: [number, number, 'note' | 'bars' | 'line' | 'sketch'][] = [
			[2.5, 66, 'note'], [2.85, 60, 'bars'], [2.5, 53, 'sketch'], [2.85, 46, 'note'], [0.6, 40, 'bars'], [1.0, 37, 'note'],
			[1.45, 40, 'sketch'], [1.9, 37, 'note'], [2.35, 40, 'line'], [2.8, 37, 'note'], [1.0, 69, 'note'], [2.0, 69, 'line']
		];
		const notes = ['#fff3a0', '#ffc8d6', '#c8e6ff', '#d4f5c0'];
		const shown = Math.min(n, SPOTS_N.length);
		for (let i = 0; i < shown; i++) {
			const [d, h, kind] = SPOTS_N[i];
			const w = 0.3, hh = 7;
			this.qL(d + 0.03, d + w + 0.03, h - hh - 1, h - 1, 'rgba(60,30,10,.22)');
			if (kind === 'note') {
				this.qL(d, d + w, h - hh, h, notes[i % notes.length]);
				for (let k = 0; k < 2; k++) this.qL(d + 0.05, d + w - 0.06 - k * 0.07, h - 2.5 - k * 2, h - 2 - k * 2, 'rgba(60,40,30,.55)');
			} else {
				this.qL(d, d + w, h - hh, h, '#fbf7ee');
				if (kind === 'bars') for (let k = 0; k < 3; k++) { const top = h - hh + 1 + Math.round(hash(i, k) * 3); this.qL(d + 0.05 + k * 0.08, d + 0.1 + k * 0.08, h - hh + 1, top + 2, ['#d8433a', '#2f78d0', '#5fae43'][k]); }
				if (kind === 'line') { const pts = [0, 1, 2, 3].map((k) => wL(d + 0.04 + k * 0.07, h - hh + 2 + Math.round(hash(i, k + 5) * 3))); this.line(pts, '#2f78d0'); }
				if (kind === 'sketch') { const c = wL(d + w / 2, h - hh / 2); this.px(c.x - 2, c.y - 2, 4, 1, '#5a5a66'); this.px(c.x - 3, c.y - 1, 1, 2, '#5a5a66'); this.px(c.x + 2, c.y - 1, 1, 2, '#5a5a66'); this.px(c.x - 2, c.y + 1, 4, 1, '#5a5a66'); this.px(c.x, c.y - 1, 1, 1, '#d8433a'); }
			}
			const pin = wL(d + w / 2, h - 1); this.px(pin.x, pin.y - 1, 1, 1, ['#d8433a', '#2f78d0', '#f0c23b'][i % 3]);
		}
		// червона нитка між частиною нотаток — як у детективів
		if (shown >= 4) this.line([wL(1.0, 66), wL(2.65, 65), wL(2.65, 50), wL(1.2, 37)].slice(0, Math.min(4, shown - 2)), 'rgba(200,50,50,.7)');
	}

	/** Постер з Патроном: піксельний джек-рассел у жилеті сапера на жовто-блакитному. */
	private patron(d1: number, d2: number, h1: number, h2: number) {
		this.qL(d1 + 0.03, d2 + 0.03, h1 - 1, h2 - 1, 'rgba(60,30,10,.25)');
		this.qL(d1, d2, h1, h2, '#2f6fbf');
		this.qL(d1, d2, h1, h1 + 11, '#ffd23a');
		this.qL(d1 + 0.04, d2 - 0.04, h1 + 1, h2 - 1, 'rgba(255,255,255,.05)');
		const u = (k: number) => d1 + (d2 - d1) * k;
		// тіло, жилет, лапи, хвіст
		this.qL(u(0.25), u(0.72), h1 + 12, h1 + 19, '#f4efe6');
		this.qL(u(0.36), u(0.62), h1 + 13, h1 + 19, '#d9663a');
		this.qL(u(0.4), u(0.45), h1 + 15, h1 + 17, '#ffd23a');
		for (const k of [0.28, 0.38, 0.6, 0.68]) this.qL(u(k), u(k + 0.05), h1 + 9, h1 + 12, '#f4efe6');
		this.qL(u(0.7), u(0.76), h1 + 19, h1 + 23, '#f4efe6');
		// голова з рудими вухами й плямою
		this.qL(u(0.12), u(0.34), h1 + 18, h1 + 26, '#f4efe6');
		this.qL(u(0.22), u(0.34), h1 + 21, h1 + 26, '#b8743c');
		this.qL(u(0.12), u(0.18), h1 + 25, h1 + 29, '#b8743c');
		this.qL(u(0.28), u(0.34), h1 + 25, h1 + 29, '#b8743c');
		const eye = wL(u(0.18), h1 + 23); this.px(eye.x, eye.y, 1, 1, '#1a1a1a');
		const nose = wL(u(0.12), h1 + 20); this.px(nose.x, nose.y, 1, 1, '#1a1a1a');
		// зірочка-нагорода
		const st = wL(u(0.78), h2 - 8); this.px(st.x - 1, st.y, 3, 1, '#ffd23a'); this.px(st.x, st.y - 1, 1, 3, '#ffd23a');
		this.line([wL(d1, h1), wL(d2, h1), wL(d2, h2), wL(d1, h2)], C.ink, 1, true);
		for (const dd of [d1 - 0.03, d2 - 0.1]) this.qL(dd, dd + 0.13, h2 - 2, h2 + 1.5, 'rgba(240,226,180,.85)');
	}

	/**
	 * Комусь треба крізь двері: стоїть за дверима чи на порозі й рушає, або йде до виходу й уже за пів секунди від порога.
	 * Хто просто проходить повз (до крісла біля вікна) — двері не чіпає.
	 */
	private doorWanted(): boolean {
		return Object.values(this.pos).some((q) => {
			const moving = Math.abs(q.tx - q.gx) > 0.01 || Math.abs(q.ty - q.gy) > 0.01;
			if (!moving) return false;
			if (q.gx < 0.3 && Math.abs(q.gy - DOOR_IN.gy) < 0.6) return true;
			return q.tx < 0 && Math.hypot(q.gx - DOOR_IN.gx, q.gy - DOOR_IN.gy) < 1.5;
		});
	}

	private poster(d1: number, d2: number, h1: number, h2: number) {
		this.qR(d1 + 0.03, d2 + 0.03, h1 - 1, h2 - 1, 'rgba(60,30,10,.2)');
		this.qR(d1, d2, h1, h2, '#f6efe0');
		this.poly([wR(d1 + 0.08, h1 + 3), wR(d2 - 0.06, h1 + 3), wR(d1 + 0.3, h1 + 14)], '#2f7f86');
		const c = wR(d1 + 0.34, h2 - 8); this.px(c.x - 4, c.y - 4, 8, 8, '#e07a4a'); this.px(c.x - 3, c.y - 5, 6, 1, '#e07a4a'); this.px(c.x - 3, c.y + 4, 6, 1, '#e07a4a');
		for (let i = 0; i < 3; i++) this.qR(d1 + 0.06, d2 - 0.1 - i * 0.08, h1 + 16 + i * 2.5, h1 + 17 + i * 2.5, '#2b2420');
		for (const dd of [d1 - 0.03, d2 - 0.1]) this.qR(dd, dd + 0.13, h2 - 2, h2 + 1.5, 'rgba(240,226,180,.85)');
	}

	private shelf(d1: number, d2: number, h: number, seed: number) {
		this.qR(d1 - 0.1, d2 + 0.1, h, h + 3, C.woodTop);
		this.qR(d1 - 0.1, d2 + 0.1, h - 2, h, C.woodDkr);
		for (const dd of [d1 + 0.15, d2 - 0.15]) this.qR(dd - 0.04, dd + 0.04, h - 6, h, C.woodDkr);
		let d = d1;
		let i = seed;
		while (d < d2 - 0.2) {
			i++;
			const kind = hash(i, 5);
			if (kind > 0.86) {
				// вазончик
				const p = wR(d + 0.2, h + 3);
				this.px(p.x - 3, p.y - 5, 6, 5, C.pot); this.px(p.x - 3, p.y - 5, 6, 1, C.potLt);
				this.px(p.x - 4, p.y - 9, 3, 4, C.leaf); this.px(p.x - 1, p.y - 11, 2, 6, C.leafDk); this.px(p.x + 1, p.y - 9, 3, 4, C.leafLt);
				if (h > 45) for (let k = 0; k < 4; k++) this.px(p.x + 2 + (k % 2), p.y - 1 + k * 3, 2, 3, k % 2 ? C.leaf : C.leafDk);
				d += 0.42;
				continue;
			}
			const w = 0.09 + hash(i, 9) * 0.07;
			const bh = 9 + Math.floor(hash(i, 4) * 5);
			const col = C.book[Math.floor(hash(i, 2) * C.book.length)];
			this.qR(d, d + w, h + 3, h + 3 + bh, col);
			this.qR(d, d + w, h + 3 + bh - 1, h + 3 + bh, 'rgba(255,255,255,.3)');
			this.qR(d, d + w, h + 6, h + 7, 'rgba(255,220,140,.6)');
			this.line([wR(d + w, h + 3), wR(d + w, h + 3 + bh)], 'rgba(40,20,10,.5)');
			d += w + 0.01;
		}
	}

	/* ─────────── обʼєкти з сортуванням по глибині ─────────── */
	private objects() {
		this.rug();
		const list: { depth: number; fn: () => void }[] = [];
		const add = (depth: number, fn: () => void) => list.push({ depth, fn });
		add(0.6, () => this.bigPlant(0.4, 0.4, 1.1));
		add(GW - 0.1, () => this.bigPlant(GW - 0.45, 0.4, 0.9));
		const up = this.up, lamp = lampAt(up), sofa = up.includes('sofa');
		if (sofa) add(SOFA.gx + 0.8 + SOFA.gy, () => this.sofa());
		else add(0.15 + 3.6 + 0.8 + 0.8, () => this.armchair(0.15, 3.6));
		// ближній підлокітник поверх того, хто сидить
		const seated = ROLES.some((r) => Math.hypot(this.pos[r].gx - ARMCHAIR.gx, this.pos[r].gy - ARMCHAIR.gy) < 0.05);
		if (!sofa) add(ARMCHAIR.gx + ARMCHAIR.gy + 1.35, () => this.box(0.31, 4.24, 0.64, 0.16, 15, C.sofaLt, C.sofa, C.sofaDk));
		else if (seated) add(ARMCHAIR.gx + ARMCHAIR.gy + 1.35, () => this.sofaArm(SOFA.gy + SOFA.d - 0.16));
		add(lamp.gx + lamp.gy + 0.2, () => this.floorLamp(lamp.gx, lamp.gy));
		if (up.includes('plants')) {
			add(LAMP2.gx + LAMP2.gy + 0.2, () => this.floorLamp(LAMP2.gx, LAMP2.gy, '#9fd6c4', '#5f9f92'));
			add(PLANTS[0].gx + PLANTS[0].gy, () => this.palm(PLANTS[0].gx, PLANTS[0].gy));
			add(PLANTS[1].gx + PLANTS[1].gy, () => this.snakePlant(PLANTS[1].gx, PLANTS[1].gy));
		}
		if (up.includes('generator')) add(PAD_OUT.gx + PAD_OUT.gy + 1, () => this.generator());
		const cat = this.catAt();
		if (cat) add(cat.depth, () => this.drawCat(cat));
		for (const r of ROLES) {
			const d = DESKS[r], sp = SPOTS[r].desk;
			// Порядок: стіл → сидіння → людина → спинка крісла (вона між нами й людиною).
			add(d.gx + d.gy + DESK_D + 0.4, () => this.desk(r, d.gx, d.gy));
			add(sp.gx + sp.gy - 0.3, () => this.chairSeat(r, sp.gx, sp.gy));
			add(sp.gx + sp.gy + 0.3, () => this.chairBack(r, sp.gx, sp.gy));
		}
		for (const k of ['strategist', 'copywriter', 'designer', 'client'] as SpriteId[]) {
			const c = this.pos[k];
			const vis = doorVis(c);
			if (vis <= 0) continue;
			// у кріслі біля вікна людина сидить поверх сидіння
			const inArmchair = k !== 'client' && Math.hypot(c.gx - ARMCHAIR.gx, c.gy - ARMCHAIR.gy) < 0.05;
			add(c.gx + c.gy + (inArmchair ? (sofa ? 0.5 : 1.3) : 0), () => this.sprite(k, vis));
		}
		// Глибина столу — по його центру: хто стоїть спереду (клієнт, дизайнер), малюється поверх, хто ззаду — під ним.
		add(2.2 + 3.6 + 1.2 + 0.8, () => this.meetingTable(2.2, 3.6));
		add(6.5 + 3.9 + 1.4 + 1.05, () => this.coffeeCorner(6.5, 3.9));
		add(7.4 + 2.6, () => { this.shadowUnder(7.3, 2.35, 0.62, 0.62); this.box(7.3, 2.35, 0.62, 0.62, 13, '#d9b98c', '#b4936a', '#a17f58'); this.qH(7.3, 2.62, 7.92, 2.7, 13, '#c8a26a'); });
		list.sort((a, b) => a.depth - b.depth).forEach((o) => o.fn());
		if (this.input.gptFor) this.gptHologram(this.input.gptFor);
	}

	private rug() {
		this.qF(1.9, 3.3, 5.1, 5.7, C.rugEdge);
		this.qF(1.98, 3.38, 5.02, 5.62, C.rug);
		this.qF(2.25, 3.65, 4.75, 5.35, C.rugIn);
		this.qF(2.45, 3.85, 4.55, 5.15, C.rug);
		// ромби в облямівці
		for (let gx = 2.1; gx < 5.0; gx += 0.36) for (const gy of [3.51, 5.49]) { const p = s(gx, gy); this.px(p.x - 1, p.y - 1, 3, 2, C.rugPat); }
		for (let gy = 3.6; gy < 5.4; gy += 0.36) for (const gx of [2.11, 4.89]) { const p = s(gx, gy); this.px(p.x - 1, p.y - 1, 3, 2, C.rugPat); }
		// бахрома
		for (let gy = 3.35; gy < 5.7; gy += 0.12) { const p = s(5.1, gy); this.px(p.x, p.y, 2, 1, '#f2d9b0'); const q = s(1.9, gy); this.px(q.x - 2, q.y, 2, 1, '#f2d9b0'); }
	}

	/** Офісне крісло як у референсі: бузкові подушки з темним кантом, сірий газліфт, хрестовина з коліщатами. */
	private chairSeat(_r: Role, cx: number, cy: number) {
		const P = { pad: '#b9bff2', padHi: '#e2e5ff', padLo: '#7f86d6', metal: '#9aa0b4', metalLo: '#5f6578', ink: '#151a22' };
		// хрестовина: чотири промені й коліщата
		for (const [dx, dy] of [[-0.22, 0], [0.22, 0], [0, -0.2], [0, 0.2]] as const) {
			this.line([at(cx, cy, 1), at(cx + dx, cy + dy, 1)], P.metalLo, 2);
			const w = at(cx + dx, cy + dy, 0);
			this.px(w.x - 1, w.y - 1, 3, 2, P.ink);
		}
		const pole = at(cx, cy, 1);
		this.px(pole.x - 1, pole.y - 7, 2, 7, P.metal);
		this.px(pole.x, pole.y - 7, 1, 7, P.metalLo);
		// сидіння: тонка подушка
		this.boxAt(cx - 0.2, cy - 0.18, 0.4, 0.36, 7, 9, P.pad, P.padLo, P.padLo, P.padHi, P.ink);
	}
	/** Спинка з нашого боку: овальна подушка на тонкій ніжці. */
	private chairBack(_r: Role, cx: number, cy: number) {
		const P = { pad: '#b9bff2', padHi: '#e2e5ff', padLo: '#7f86d6', metal: '#5f6578', ink: '#151a22' };
		const st = at(cx, cy + 0.2, 9);
		this.px(st.x - 1, st.y - 3, 2, 3, P.metal);
		const gx = cx - 0.17, gy = cy + 0.2;
		this.qFace(gx, gx + 0.34, gy, 11, 19, P.pad);
		this.qFace(gx, gx + 0.04, gy, 11, 19, P.padHi);
		this.qFace(gx + 0.28, gx + 0.34, gy, 11, 19, P.padLo);
		this.qFace(gx, gx + 0.34, gy, 11, 12, P.padLo);
		this.line([at(gx, gy, 11), at(gx, gy, 19), at(gx + 0.34, gy, 19), at(gx + 0.34, gy, 11)], P.ink, 1, true);
	}

	private desk(r: Role, gx: number, gy: number) {
		const w = DESK_W, d = DESK_D, h = DESK_H;
		this.shadowUnder(gx, gy, w, d);
		this.box(gx, gy, w, d, h, C.woodTop, C.wood, C.woodDk);
		// ящики на передній грані
		for (const [a, b] of [[0.08, 0.7], [0.85, 1.47]]) {
			this.qFace(gx + a, gx + b, gy + d, 3, h - 3, C.woodTop);
			this.qFace(gx + a + 0.02, gx + b - 0.02, gy + d, 4, h - 4, C.wood);
			this.line([at(gx + a, gy + d, 9.5), at(gx + b, gy + d, 9.5)], C.woodDkr);
			const hp = at(gx + (a + b) / 2, gy + d, 12.5); this.px(hp.x - 1, hp.y, 3, 1, C.brass);
			const hp2 = at(gx + (a + b) / 2, gy + d, 6.5); this.px(hp2.x - 1, hp2.y, 3, 1, C.brass);
		}
		// техніка дивиться екраном на людину за столом — глядач бачить кришки зі спини
		const asking = this.input.gptFor === r;
		if (r === 'designer') this.monitor(gx + 0.12, gy + 0.12, h, asking);
		this.macbook(r === 'designer' ? gx + 0.8 : gx + 0.5, gy + 0.42, h, asking);
		// папери, кружка, олівці
		this.qH(gx + 0.12, gy + 0.55, gx + 0.44, gy + 0.82, h + 0.4, C.paper);
		this.qH(gx + 0.15, gy + 0.52, gx + 0.47, gy + 0.79, h + 1, C.paperDk);
		this.qH(gx + 0.17, gy + 0.54, gx + 0.45, gy + 0.77, h + 1.4, C.paper);
		this.mug(gx + 1.32, gy + 0.66, h);
		const pc = at(gx + 1.38, gy + 0.3, h); this.px(pc.x - 2, pc.y - 4, 4, 4, '#5a6fa8'); this.px(pc.x - 1, pc.y - 7, 1, 3, '#f0c23b'); this.px(pc.x + 1, pc.y - 6, 1, 2, '#c8463a');
		if (r === 'strategist') this.smallPlant(gx + 1.2, gy + 0.78, h);
		if (r === 'copywriter') { const st = at(gx + 1.1, gy + 0.72, h); this.px(st.x - 3, st.y - 2, 6, 2, '#f0c23b'); this.px(st.x - 2, st.y - 3, 5, 1, '#ffd77a'); }
	}

	/** MacBook: тонка основа, кришка на задньому краї — екран дивиться на людину перед столом і на нас. */
	private macbook(gx: number, gy: number, h: number, glow: boolean) {
		const w = 0.42, d = 0.26;
		// кришка-екран на задньому краї
		this.qFace(gx + 0.01, gx + w - 0.01, gy, h + 1, h + 10, '#b9c0c9');
		this.qFace(gx + 0.04, gx + w - 0.04, gy, h + 2, h + 9, glow ? '#1f8f7a' : '#26323a');
		const on = glow ? C.gpt : C.screenOn;
		if (!this.dark) for (let i = 0; i < 3; i++) this.qFace(gx + 0.07, gx + 0.07 + 0.1 + ((i * 7) % 4) * 0.04, gy, h + 7 - i * 1.6, h + 7.7 - i * 1.6, on);
		this.line([at(gx + 0.01, gy, h + 1), at(gx + w - 0.01, gy, h + 1), at(gx + w - 0.01, gy, h + 10), at(gx + 0.01, gy, h + 10)], C.ink, 1, true);
		// основа з клавіатурою
		this.qH(gx, gy, gx + w, gy + d, h + 1, '#c9ced6');
		this.qH(gx + 0.04, gy + 0.03, gx + w - 0.04, gy + 0.15, h + 1.2, '#9aa1ab');
		this.qFace(gx, gx + w, gy + d, h, h + 1, '#8f96a0');
	}

	/** Монітор дизайнера: екран до нас, на ньому макет. */
	private monitor(gx: number, gy: number, h: number, glow: boolean) {
		const w = 0.6;
		this.qH(gx + 0.2, gy + 0.04, gx + 0.4, gy + 0.2, h + 0.6, '#3a3f46');
		this.qFace(gx + 0.27, gx + 0.33, gy + 0.12, h, h + 6, '#2c3036');
		this.qFace(gx, gx + w, gy + 0.12, h + 5, h + 18, '#2c3036');
		this.qFace(gx + 0.03, gx + w - 0.03, gy + 0.12, h + 6, h + 17, this.dark ? '#1a1d24' : glow ? '#1f8f7a' : '#f2ead8');
		if (!glow && !this.dark) {
			this.qFace(gx + 0.08, gx + 0.3, gy + 0.12, h + 9, h + 15, '#d98a63');
			this.qFace(gx + 0.34, gx + 0.54, gy + 0.12, h + 13, h + 15, '#2b2420');
			this.qFace(gx + 0.34, gx + 0.5, gy + 0.12, h + 10, h + 11, '#9aa1ab');
		}
		this.line([at(gx, gy + 0.12, h + 5), at(gx + w, gy + 0.12, h + 5), at(gx + w, gy + 0.12, h + 18), at(gx, gy + 0.12, h + 18)], C.ink, 1, true);
	}

	/** Кружка як у піксель-референсі: біла з блакитною тінню, темна кава зверху, вушко. */
	private mug(gx: number, gy: number, base: number) {
		const p = s(gx, gy), x = p.x - 3, y = p.y - base - 6;
		this.px(x, y, 6, 6, '#eef1f8');
		this.px(x + 4, y + 1, 2, 5, '#b9c2d8');
		this.px(x, y, 6, 1, '#ffffff');
		this.px(x + 1, y, 4, 1, '#4a2412');
		this.px(x + 6, y + 1, 2, 1, '#b9c2d8'); this.px(x + 7, y + 2, 1, 2, '#b9c2d8'); this.px(x + 6, y + 4, 2, 1, '#b9c2d8');
		this.px(x, y + 5, 6, 1, '#9aa3bc');
		this.line([{ x: x - 0.5, y: y }, { x: x - 0.5, y: y + 6 }], 'rgba(40,30,40,.5)');
	}

	private smallPlant(gx: number, gy: number, base: number) {
		const p = at(gx, gy, base);
		this.px(p.x - 2, p.y - 4, 5, 4, C.potLt); this.px(p.x - 2, p.y - 4, 5, 1, '#f2b089');
		this.px(p.x - 3, p.y - 8, 3, 4, C.leaf); this.px(p.x, p.y - 10, 2, 6, C.leafDk); this.px(p.x + 1, p.y - 7, 3, 3, C.leafLt);
	}

	private bigPlant(gx: number, gy: number, sc: number) {
		const p = s(gx, gy);
		const pw = Math.round(10 * sc), ph = Math.round(9 * sc);
		this.poly([{ x: p.x, y: p.y + 2 }, { x: p.x + 9, y: p.y - 2 }, { x: p.x, y: p.y - 5 }, { x: p.x - 9, y: p.y - 2 }], 'rgba(60,30,15,.22)');
		this.px(p.x - pw / 2, p.y - ph, pw, ph, C.pot);
		this.px(p.x - pw / 2, p.y - ph, 2, ph, C.potLt);
		this.px(p.x - pw / 2 - 1, p.y - ph - 2, pw + 2, 3, C.potDk);
		this.px(p.x - pw / 2 - 1, p.y - ph - 2, pw + 2, 1, C.potLt);
		// стовбур і великі листки в три тони з темною обводкою
		this.px(p.x, p.y - ph - 18 * sc, 1, 18 * sc, C.woodDk);
		const leaves: [number, number, number, number][] = [[-7, -12, 0, -1], [6, -14, 1, 1], [-6, -22, 2, -1], [7, -24, 0, 1], [-1, -33, 1, 0], [-8, -30, 2, -1], [5, -32, 0, 1], [0, -20, 1, 1]];
		for (const [lx, ly, tone, dir] of leaves) this.leaf(p.x + lx * sc, p.y - ph + ly * sc, dir, tone, sc);
	}

	/** Загострений листок: тон, жилка, темна обводка. dir: −1 вліво, 1 вправо, 0 угору. */
	private leaf(x: number, y: number, dir: number, tone: number, sc = 1) {
		const L = 6 * sc, W = 2.6 * sc;
		const tip = dir === 0 ? { x, y: y - L } : { x: x + dir * L, y: y - L * 0.35 };
		const pts = dir === 0
			? [{ x: x - W, y }, tip, { x: x + W, y }, { x, y: y + 1.5 }]
			: [{ x, y: y - W }, tip, { x, y: y + W }, { x: x - dir * 1.5, y }];
		this.poly(pts, tone === 0 ? C.leafDk : tone === 1 ? C.leaf : C.leafLt);
		this.line([{ x, y }, tip], tone === 2 ? C.leaf : C.leafLt);
		this.line([...pts, pts[0]], C.leafInk);
	}

	private armchair(gx: number, gy: number) {
		this.shadowUnder(gx, gy, 0.8, 0.8);
		this.box(gx, gy, 0.8, 0.8, 9, C.sofa, C.sofaDk, C.sofaDk);
		this.box(gx, gy, 0.16, 0.8, 22, C.sofaLt, C.sofaDk, C.sofa);
		this.box(gx + 0.16, gy, 0.64, 0.16, 15, C.sofaLt, C.sofa, C.sofaDk);
		this.box(gx + 0.16, gy + 0.64, 0.64, 0.16, 15, C.sofaLt, C.sofa, C.sofaDk);
		this.qH(gx + 0.22, gy + 0.2, gx + 0.74, gy + 0.6, 10, '#b86a7c');
		// плед і книжка
		this.qH(gx + 0.4, gy + 0.18, gx + 0.7, gy + 0.62, 10.5, '#e8c27a');
		for (let k = gy + 0.22; k < gy + 0.6; k += 0.1) this.qH(gx + 0.4, k, gx + 0.7, k + 0.03, 10.7, '#c8463a');
	}

	/** Диван на трьох уздовж лівої стіни: бірюзовий, з двома подушками. */
	private sofa() {
		const { gx, gy, d } = SOFA, K = { top: '#3f9a94', lt: '#5cb8b0', side: '#2c7470', dk: '#1f5855' };
		this.shadowUnder(gx, gy, 0.8, d);
		this.box(gx, gy, 0.8, d, 9, K.top, K.dk, K.side, false);
		this.box(gx, gy, 0.18, d, 23, K.lt, K.side, K.dk);
		this.sofaArm(gy);
		// три сидіння: шви й світлий кант
		const a = gy + 0.16, seat = (d - 0.32) / 3;
		for (let i = 0; i < 3; i++) {
			const y1 = a + i * seat + 0.02, y2 = a + (i + 1) * seat - 0.02;
			this.boxAt(gx + 0.2, y1, 0.58, y2 - y1, 8, 11, K.lt, K.side, K.side, '#86d2ca', K.dk);
		}
		// ґудзики на спинці
		for (let i = 0; i < 3; i++) { const p = at(gx + 0.18, a + (i + 0.5) * seat, 18); this.px(p.x, p.y, 1, 1, K.dk); }
		// подушки в дальньому кутку й біля ближнього підлокітника
		const pillow = (py: number, col: string, hi: string) => {
			const p = at(gx + 0.32, py, 11);
			this.px(p.x - 4, p.y - 8, 8, 8, '#2a2a34'); this.px(p.x - 3, p.y - 7, 6, 6, col); this.px(p.x - 3, p.y - 7, 6, 1, hi); this.px(p.x - 1, p.y - 5, 2, 2, hi);
		};
		pillow(gy + 0.3, '#f0b84a', '#ffd98a');
		this.sofaArm(gy + d - 0.16);
	}
	private sofaArm(gy: number) {
		this.box(SOFA.gx + 0.18, gy, 0.62, 0.16, 16, '#5cb8b0', '#2c7470', '#1f5855');
	}

	/** Пальма: тонкі стебла з горщика й дугасте перисте листя. */
	private palm(gx: number, gy: number) {
		const p = s(gx, gy);
		this.poly([{ x: p.x, y: p.y + 3 }, { x: p.x + 9, y: p.y - 1 }, { x: p.x, y: p.y - 5 }, { x: p.x - 9, y: p.y - 1 }], 'rgba(60,30,15,.22)');
		// [куди гнеться, висота злому, як низько звисає кінчик, тон]
		const fronds = [[-12, 17, 7, 0], [12, 16, 7, 0], [-6, 24, 3, 0], [7, 23, 4, 0], [-10, 21, 9, 1], [10, 20, 8, 1], [1, 26, 1, 1], [-7, 13, 5, 2], [8, 12, 5, 2]] as const;
		const cells: { x: number; y: number; c: string }[] = [];
		for (const [dx, h, drop, tone] of fronds) {
			const n = 16, col = tone === 0 ? C.leafDk : tone === 1 ? C.leaf : '#6fb857', hi = tone === 0 ? C.leaf : C.leafLt;
			for (let i = 0; i <= n; i++) {
				const u = i / n, v = 1 - u;
				// крива: з горщика вгору, злам і дуга донизу
				const x = Math.round(p.x + 2 * u * v * dx * 0.15 + u * u * dx), y = Math.round(p.y - 8 - (2 * u * v * h * 1.25 + u * u * (h - drop)));
				cells.push({ x, y, c: u < 0.4 ? C.leafDk : hi });
				if (u >= 0.4 && u < 0.97) {
					const w = u > 0.85 ? 1 : 2;
					for (let k = 1; k <= w; k++) { cells.push({ x: x + (i % 2 ? 0 : Math.sign(dx)), y: y + k, c: col }); if (i % 2) cells.push({ x, y: y - (k > 1 ? 0 : 1), c: col }); }
				}
			}
		}
		for (const q of cells) this.px(q.x - 1, q.y, 3, 1, C.leafInk);
		for (const q of cells) this.px(q.x, q.y - 1, 1, 3, C.leafInk);
		for (const q of cells) this.px(q.x, q.y, 1, 1, q.c);
		this.px(p.x - 6, p.y - 9, 12, 10, C.ink); this.px(p.x - 5, p.y - 8, 10, 8, '#e6ebf2'); this.px(p.x + 2, p.y - 8, 3, 8, '#bcc6d6'); this.px(p.x - 5, p.y - 5, 10, 1, '#5a8fd8');
	}

	/** Сансевієрія: прямі смугасті леза. */
	private snakePlant(gx: number, gy: number) {
		const p = s(gx, gy);
		this.poly([{ x: p.x, y: p.y + 3 }, { x: p.x + 8, y: p.y - 1 }, { x: p.x, y: p.y - 5 }, { x: p.x - 8, y: p.y - 1 }], 'rgba(60,30,15,.22)');
		for (const [dx, h, lean] of [[-4, 13, -1], [4, 14, 1], [-1, 20, 0], [2, 17, 0]] as const) {
			for (let i = 0; i < h; i++) {
				const w = i > h - 4 ? 1 : 3, x = p.x + dx + Math.round((lean * i) / 6) + (w === 1 ? 1 : 0), y = p.y - 7 - i;
				this.px(x - 1, y, w + 2, 1, C.leafInk);
				this.px(x, y, w, 1, i % 4 === 1 ? C.leafLt : C.leaf);
				if (w > 1) this.px(x + 2, y, 1, 1, C.leafDk);
			}
		}
		this.px(p.x - 6, p.y - 8, 12, 9, C.ink); this.px(p.x - 5, p.y - 7, 10, 7, '#e07a5a'); this.px(p.x + 2, p.y - 7, 3, 7, '#b85a40'); this.px(p.x - 5, p.y - 7, 10, 1, '#f5a688');
	}

	/** Кашпо на стіні з довгими пагонами. */
	private hangingPlant(p: P, len: number) {
		this.px(p.x - 5, p.y - 5, 10, 6, C.ink); this.px(p.x - 4, p.y - 4, 8, 4, '#e6ebf2'); this.px(p.x + 2, p.y - 4, 2, 4, '#bcc6d6');
		for (const [dx, dy] of [[-6, -7], [-3, -9], [0, -8], [3, -9], [5, -7]]) { this.px(p.x + dx - 1, p.y + dy - 1, 4, 4, C.leafInk); this.px(p.x + dx, p.y + dy, 2, 2, dx % 2 ? C.leafLt : C.leaf); }
		for (const [dx, k] of [[-6, 1], [-2, 0.6], [3, 0.8], [6, 0.5]] as const) for (let i = 0; i < len * k; i += 3) {
			const x = p.x + dx + (Math.floor(i / 3) % 2), y = p.y - 3 + i;
			this.px(x, y, 1, 3, C.leafDk); this.px(x - 1, y + 1, 2, 2, i % 2 ? C.leaf : C.leafLt); this.px(x + 1, y, 1, 2, C.leafDk);
		}
	}

	/** Генератор на металевому майданчику за правим краєм: червона рама, бак, вихлоп — надвір, кабель — у кімнату. */
	private generator() {
		const { gx, gy, w, d } = PAD_OUT, run = !!this.input.blackout;
		// майданчик і кронштейни
		this.box(gx - 0.04, gy, w, d, 0, '#8e9aa6', '#5f6a75', '#5f6a75', false);
		this.qSide(gx + w - 0.04, gy, gy + d, -3, 0, '#4c5560'); this.qFace(gx - 0.04, gx + w - 0.04, gy + d, -3, 0, '#5f6a75');
		for (let k = 0.1; k < d; k += 0.14) this.line([at(gx, gy + k, 0), at(gx + w - 0.08, gy + k, 0)], '#6f7b88');
		this.line([at(gx - 0.04, gy, 0), at(gx + w - 0.04, gy, 0), at(gx + w - 0.04, gy, -3), at(gx + w - 0.04, gy + d, -3), at(gx - 0.04, gy + d, -3), at(gx - 0.04, gy + d, 0)], '#1f2530', 1, true);
		// корпус трохи тремтить, коли працює
		const j = run && Math.floor(this.t * 14) % 2 ? 0.4 : 0;
		const x = gx + 0.08, y = gy + 0.2, z = 1 + j;
		this.boxAt(x, y, 0.38, 0.66, z, z + 9, '#4a4f5c', '#2c303b', '#3a3f4b', '#7f8797', '#14161d');
		this.boxAt(x, y, 0.38, 0.66, z + 9, z + 14, '#e8503e', '#a82e24', '#c73a2e', '#ff9a86', '#14161d');
		// рамка, бак з кришкою
		const cap = at(x + 0.19, y + 0.2, z + 14); this.px(cap.x - 2, cap.y - 2, 4, 2, '#14161d'); this.px(cap.x - 1, cap.y - 2, 2, 1, '#9aa3b2');
		// панель: розетка й лампочка
		const pn = at(x + 0.38, y + 0.33, z + 5); this.px(pn.x - 5, pn.y - 2, 10, 6, '#14161d'); this.px(pn.x - 4, pn.y - 1, 3, 3, '#c9ced6'); this.px(pn.x - 3, pn.y, 1, 1, '#14161d');
		const on = run ? Math.sin(this.t * 6) > -0.4 : false;
		this.px(pn.x + 1, pn.y, 2, 2, on ? '#8cff7a' : run ? '#2f7a34' : '#6a2a26');
		if (on) { this.o.globalAlpha = 0.35; this.px(pn.x, pn.y - 1, 4, 4, '#8cff7a'); this.o.globalAlpha = 1; }
		// кабель під стіну
		this.line([at(x, y + 0.5, z + 2), at(gx - 0.1, y + 0.56, 0), at(7.7, y + 0.7, 0.5)], '#14161d');
		if (run) for (let i = 0; i < 3; i++) {
			const ph = (this.t * 0.6 + i / 3) % 1, e = at(x + 0.3, y, z + 6 + ph * 16);
			this.o.globalAlpha = (1 - ph) * 0.45;
			this.px(e.x + 2 + ph * 6, e.y, 2 + ph * 2, 2 + ph * 2, '#c9ced6');
		}
		this.o.globalAlpha = 1;
	}

	private floorLamp(gx: number, gy: number, shade = '#f2d69a', rim = '#d9b06a') {
		const p = s(gx, gy);
		this.px(p.x - 3, p.y - 1, 6, 2, C.woodDkr);
		this.px(p.x, p.y - 30, 1, 29, C.woodDkr);
		this.poly([{ x: p.x - 6, y: p.y - 30 }, { x: p.x + 6, y: p.y - 30 }, { x: p.x + 4, y: p.y - 38 }, { x: p.x - 4, y: p.y - 38 }], shade);
		this.line([{ x: p.x - 6, y: p.y - 30 }, { x: p.x + 6, y: p.y - 30 }, { x: p.x + 4, y: p.y - 38 }, { x: p.x - 4, y: p.y - 38 }], C.ink, 1, true);
		this.px(p.x - 5, p.y - 31, 10, 1, rim);
	}

	private meetingTable(gx: number, gy: number) {
		const w = 2.4, d = 1.6, h = 15;
		this.shadowUnder(gx, gy, w, d);
		this.box(gx + w / 2 - 0.16, gy + d / 2 - 0.16, 0.32, 0.32, h - 2, C.woodDk, C.woodDkr, C.woodDkr, false);
		this.box(gx, gy, w, d, h, C.woodTop, C.wood, C.woodDk);
		// волокна стільниці
		for (let i = 0; i < 8; i++) { const p = at(gx + 0.2 + hash(i, 11) * 2, gy + 0.2 + hash(i, 12) * 1.2, h); this.px(p.x, p.y, 3, 1, '#b67c48'); }
		this.qH(gx + 0.3, gy + 0.3, gx + 0.95, gy + 0.78, h + 0.4, C.paper);
		for (let i = 0; i < 3; i++) this.qH(gx + 0.38, gy + 0.4 + i * 0.12, gx + 0.85, gy + 0.44 + i * 0.12, h + 0.8, '#b8ad98');
		this.pizza(gx + 1.15, gy + 0.5, h);
		this.mug(gx + 2.05, gy + 0.42, h);
		this.mug(gx + 0.55, gy + 1.25, h);
		// ваза з квітами
		const v = at(gx + 1.0, gy + 1.25, h);
		this.px(v.x - 2, v.y - 6, 4, 6, '#7ba7d4'); this.px(v.x - 2, v.y - 6, 1, 6, '#a9c8e8');
		for (const [fx, fy, col] of [[-3, -10, '#f2a0b8'], [1, -12, '#ffd27a'], [3, -9, '#f6f2ea'], [-1, -14, '#e0546a']] as const) { this.px(v.x + fx, v.y + fy, 2, 2, col); this.px(v.x + fx, v.y + fy + 2, 1, 3, C.leafDk); }
	}

	/** Відкрита коробка піци на столі: пласке дно, піца з одним з'їденим шматком, кришка відкинута назад. */
	private pizza(bx: number, by: number, h: number) {
		const w = 0.66, d = 0.66, t = 2;
		// кришка стоїть вертикально на задньому краї
		this.qFace(bx, bx + w, by, h + t, h + t + 15, '#e6cfa0');
		this.qFace(bx + 0.04, bx + w - 0.04, by, h + t + 1, h + t + 14, '#dcc08c');
		this.qFace(bx + 0.18, bx + 0.32, by, h + t + 6, h + t + 9, 'rgba(160,110,50,.35)');
		this.line([at(bx, by, h + t), at(bx, by, h + t + 15), at(bx + w, by, h + t + 15), at(bx + w, by, h + t)], C.ink);
		// дно-лоток
		this.qFace(bx, bx + w, by + d, h, h + t, '#c9a86e');
		this.qSide(bx + w, by, by + d, h, h + t, '#b8955c');
		this.qH(bx, by, bx + w, by + d, h + t, '#d9bf8a');
		this.line([at(bx, by + d, h + t), at(bx + w, by + d, h + t), at(bx + w, by, h + t), at(bx + w, by, h), at(bx + w, by + d, h), at(bx, by + d, h), at(bx, by + d, h + t)], C.ink);
		// піца: коло на площині лотка, скоринка й сир
		const cx = bx + w / 2, cy = by + d / 2, z = h + t + 0.4;
		const ring = (r: number, from = 0, to = Math.PI * 2) => {
			const pts: P[] = [];
			for (let k = 0; k <= 16; k++) { const a = from + ((to - from) * k) / 16; pts.push(at(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z)); }
			return pts;
		};
		this.poly(ring(0.31), '#8a4a22');
		this.poly(ring(0.29), '#e0a060');
		this.poly(ring(0.25), '#d0553a');
		this.poly(ring(0.23), '#f5c64e');
		// нарізка
		for (const ang of [0.4, 1.45, 2.5, 3.55, 4.6, 5.65]) { const e = at(cx + Math.cos(ang) * 0.22, cy + Math.sin(ang) * 0.22, z); this.line([at(cx, cy, z), e], 'rgba(200,140,40,.7)'); }
		// пепероні з відблиском
		for (const [dx, dy] of [[-0.11, -0.07], [0.08, -0.11], [0.12, 0.05], [-0.03, 0.12], [-0.13, 0.06], [0.0, 0.0]] as const) {
			const p = at(cx + dx, cy + dy, z);
			this.px(p.x - 1, p.y - 1, 3, 2, '#b02a24'); this.px(p.x - 1, p.y - 1, 1, 1, '#e0655a');
		}
		// з'їдений шматок: клин лотка поверх піци
		this.poly([at(cx, cy, z + 0.1), ...ring(0.32, -0.3, 0.6).map((p) => ({ x: p.x, y: p.y - 0.1 }))], '#d9bf8a');
	}

	private coffeeCorner(gx: number, gy: number) {
		const CH = 18;
		this.shadowUnder(gx, gy, 1.4, 1.05);
		this.box(gx, gy, 1.4, 1.05, CH, C.woodTop, C.wood, C.woodDk);
		for (const [a, b] of [[0.06, 0.66], [0.74, 1.34]]) {
			this.qFace(gx + a, gx + b, gy + 1.05, 3, CH - 3, C.woodTop);
			this.qFace(gx + a + 0.03, gx + b - 0.03, gy + 1.05, 4, CH - 4, C.wood);
			const k = at(gx + (a > 0.5 ? a + 0.08 : b - 0.08), gy + 1.05, 10); this.px(k.x, k.y, 1, 2, C.brass);
		}
		this.qH(gx + 0.04, gy + 0.04, gx + 1.36, gy + 1.01, CH + 0.5, '#e8dcc0');
		if (this.up.includes('coffee')) this.espresso(gx + 0.1, gy + 0.2, CH);
		else this.dripMachine(gx, gy, CH);
		// банки з кавою й печивом
		const j = at(gx + 1.05, gy + 0.3, CH);
		this.px(j.x - 2, j.y - 7, 5, 7, '#e8e0cc'); this.px(j.x - 2, j.y - 8, 5, 2, '#a86a3a'); this.px(j.x - 1, j.y - 5, 3, 3, '#6b4226');
		this.mug(gx + 1.2, gy + 0.74, CH + 0.5);
		this.bigPlant(gx + 0.26, gy + 1.42, 0.7);
	}

	private dripMachine(gx: number, gy: number, CH: number) {
		// крапельна кавоварка: сланцевий корпус зі світлими гранями, бак позаду, головка над колбою
		const mx = gx + 0.16, my = gy + 0.18, mw = 0.46, md = 0.46, z = CH;
		const K = { top: '#5d5776', right: '#26223a', front: '#3a3553', hi: '#a19cbd', ink: '#141222' };
		this.boxAt(mx, my, mw, md, z, z + 3, K.top, K.right, K.front, K.hi, K.ink);
		this.boxAt(mx, my, mw, 0.2, z + 3, z + 22, K.top, K.right, K.front, K.hi, K.ink);
		// колба на плиті під головкою
		const c0 = at(mx + 0.22, my + 0.34, z + 3);
		const level = Math.max(0, Math.min(1, this.input.coffee ?? 0));
		this.px(c0.x - 5, c0.y - 11, 10, 11, 'rgba(205,215,235,.55)');
		this.px(c0.x - 5, c0.y - 11, 10, 1, '#2a2640');
		const fill = Math.round(level * 8);
		if (fill) {
			this.px(c0.x - 5, c0.y - fill, 10, fill, '#4a2412');
			this.px(c0.x - 5, c0.y - fill, 10, 1, '#c4743c');
			this.px(c0.x - 4, c0.y - fill + 1, 2, Math.max(1, fill - 2), '#7a4a2a');
		}
		this.px(c0.x - 4, c0.y - 10, 1, 8, 'rgba(255,255,255,.75)');
		this.px(c0.x + 5, c0.y - 9, 2, 1, '#2a2640'); this.px(c0.x + 6, c0.y - 9, 1, 5, '#2a2640'); this.px(c0.x + 5, c0.y - 5, 2, 1, '#2a2640');
		this.line([{ x: c0.x - 6, y: c0.y }, { x: c0.x - 6, y: c0.y - 11 }], K.ink);
		this.line([{ x: c0.x + 5, y: c0.y }, { x: c0.x + 5, y: c0.y - 11 }], K.ink);
		// поки вариться — крапля з фільтра
		if (level > 0 && level < 1) { const dy = Math.floor((this.t * 6) % 3); this.px(c0.x, c0.y - 12 + dy, 1, 1, '#4a2412'); }
		this.boxAt(mx, my, mw, md, z + 22, z + 28, K.top, K.right, K.front, K.hi, K.ink);
		// кнопки на основі: синя й помаранчева
		const bt = at(mx + 0.1, my + md, z + 1.5);
		this.px(bt.x - 1, bt.y - 1, 2, 2, '#2f78d0'); this.px(bt.x + 3, bt.y, 2, 1, '#d98a3a');
		// пара — лише коли кава є
		for (let i = 0; i < (level > 0 ? 3 : 0); i++) {
			const ph = (this.t * 0.5 + i * 0.33) % 1;
			const p = at(mx + 0.3, my + 0.25, z + 29 + ph * 12);
			this.o.globalAlpha = (1 - ph) * 0.55;
			this.px(p.x + Math.sin(ph * 7 + i * 1.7) * 2 - 1, p.y, 2, 2, '#ffffff');
		}
		this.o.globalAlpha = 1;
	}

	/** Ріжкова кавоварка: хромований корпус з червоним боком, два ріжки, чашки зверху гріються. */
	private espresso(mx: number, my: number, z: number) {
		const K = { top: '#dfe6ee', right: '#8b97a6', front: '#b9c4d0', hi: '#ffffff', ink: '#1b1f2a' };
		const R = { top: '#e8503e', right: '#a82e24', front: '#cf3f32', hi: '#ff9a86' };
		const w = 0.78, d = 0.5;
		this.boxAt(mx, my, w, d, z, z + 4, K.top, K.right, K.front, K.hi, K.ink);
		for (let i = 0; i < 6; i++) { const q = at(mx + 0.1 + i * 0.12, my + 0.42, z + 4); this.px(q.x, q.y, 2, 1, '#6f7b88'); }
		this.boxAt(mx, my, w, 0.22, z + 4, z + 17, R.top, R.right, R.front, R.hi, K.ink);
		this.boxAt(mx, my, w, 0.42, z + 17, z + 25, K.top, K.right, K.front, K.hi, K.ink);
		this.qFace(mx + 0.03, mx + w - 0.03, my + 0.42, z + 18, z + 20, R.front);
		// манометр і кнопки
		const m = at(mx + 0.39, my + 0.42, z + 23); this.px(m.x - 2, m.y - 2, 5, 5, K.ink); this.px(m.x - 1, m.y - 1, 3, 3, '#ffffff'); this.px(m.x, m.y - 1, 1, 2, '#d8433a');
		for (const [u, col] of [[0.12, '#6fd08a'], [0.66, '#ffd27a']] as const) { const q = at(mx + u, my + 0.42, z + 22.5); this.px(q.x, q.y, 2, 2, this.dark ? '#59626e' : col); }
		const level = Math.max(0, Math.min(1, this.input.coffee ?? 0)), pouring = level > 0 && level < 1;
		for (const u of [0.2, 0.58]) {
			// ріжок з ручкою, під ним чашка
			const g = at(mx + u, my + 0.36, z + 16);
			this.px(g.x - 3, g.y, 6, 2, K.ink); this.px(g.x - 2, g.y + 2, 4, 1, '#6f7b88'); this.px(g.x - 1, g.y + 2, 2, 4, K.ink);
			const c = at(mx + u, my + 0.38, z + 4);
			this.px(c.x - 3, c.y - 5, 7, 5, K.ink); this.px(c.x - 2, c.y - 4, 4, 4, '#ffffff'); this.px(c.x + 2, c.y - 3, 1, 2, '#b9c2d8');
			if (level > 0) this.px(c.x - 2, c.y - 4, 4, 1, '#4a2412');
			if (pouring) this.px(c.x, c.y - 7 + (Math.floor(this.t * 8) % 2), 1, 3, '#4a2412');
		}
		// паровик збоку
		const st = at(mx + w, my + 0.34, z + 15); this.px(st.x, st.y, 1, 9, '#6f7b88'); this.px(st.x - 1, st.y + 8, 2, 1, K.ink);
		// чашки на решітці зверху
		for (const [u, v] of [[0.16, 0.12], [0.36, 0.12], [0.56, 0.12], [0.26, 0.28], [0.48, 0.28]] as const) { const q = at(mx + u, my + v, z + 25); this.px(q.x - 2, q.y - 4, 5, 4, K.ink); this.px(q.x - 1, q.y - 3, 3, 3, '#ffffff'); this.px(q.x + 1, q.y - 3, 1, 3, '#cdd5e2'); }
		for (let i = 0; i < (level > 0 ? 4 : 0); i++) {
			const ph = (this.t * 0.6 + i * 0.25) % 1, q = at(mx + (i % 2 ? 0.2 : 0.58), my + 0.38, z + 10 + ph * 14);
			this.o.globalAlpha = (1 - ph) * 0.6;
			this.px(q.x + Math.sin(ph * 7 + i * 1.7) * 2 - 4, q.y, 2, 2, '#ffffff');
		}
		this.o.globalAlpha = 1;
	}

	/* ─────────── кіт ─────────── */
	/** Чи вільне місце: на крісло, куди сідає або вже сидить людина, кіт не лізе. */
	private seatTaken(): boolean {
		return ROLES.some((r) => this.pos[r].tx === ARMCHAIR.gx && this.pos[r].ty === ARMCHAIR.gy);
	}
	private catSpot(): CatSpot {
		return this.cat.waits ? CAT_WAITS : catSpots(this.up)[this.cat.spot] ?? catSpots(this.up)[0];
	}
	/** Кіт сам собі пан: поспав, посидів, пішов на інше місце. Випадковість — від лічильника, тож кадри повторювані. */
	private catLive(dt: number) {
		const c = this.cat;
		// меблі змінились (крісло → диван): кіт опиняється на новому місці, а не в повітрі
		const here = this.catSpot();
		if (!c.path.length && !c.jump && (Math.abs(c.gx - here.gx) > 0.01 || Math.abs(c.gy - here.gy) > 0.01 || c.h !== (here.h ?? 0))) this.catGo(c.spot);
		if (c.jump) {
			const j = c.jump;
			j.k = Math.min(1, j.k + dt / 0.42);
			c.gx = j.from.gx + (j.to.gx - j.from.gx) * j.k;
			c.gy = j.from.gy + (j.to.gy - j.from.gy) * j.k;
			c.h = j.from.h + (j.to.h - j.from.h) * j.k + Math.sin(j.k * Math.PI) * 9;
			if (j.k >= 1) { c.h = j.to.h; c.jump = null; if (!c.path.length) this.catSettle(); }
			return;
		}
		if (c.path.length) {
			let left = 1.15 * dt;
			while (left > 0 && c.path.length) {
				const w = c.path[0], dx = w.gx - c.gx, dy = w.gy - c.gy, d = Math.hypot(dx, dy);
				if (Math.abs(dx - dy) > 0.02) c.left = dx - dy < 0;
				if (d > left) { c.gx += (dx / d) * left; c.gy += (dy / d) * left; c.walk += left; break; }
				c.gx = w.gx; c.gy = w.gy; c.walk += d; left -= d;
				c.path.shift();
			}
			if (!c.path.length) {
				const to = this.catSpot();
				if (to.h) this.catJump({ gx: to.gx, gy: to.gy, h: to.h });
				else this.catSettle();
			}
			return;
		}
		if (c.waits !== !!this.input.alert) { c.waits = !!this.input.alert; this.catGo(c.spot, c.waits ? CAT_WAITS : undefined); return; }
		if (c.waits) { c.sleep = false; return; }
		if (c.spot === CAT_ON_SEAT && this.seatTaken() && !this.up.includes('sofa')) { this.catNext(); return; }
		// прийшов клієнт — прокидається подивитись
		if (c.sleep && this.t - this.noticeAt < 1) { c.sleep = false; c.until = Math.max(c.until, this.t + 7); }
		if (this.t >= c.until) this.catNext();
	}
	private catNext() {
		const c = this.cat, list = catSpots(this.up);
		// задрімав там, де сидів, або пішов далі
		if (!c.sleep && list[c.spot]?.sleep && hash(++c.n, 5) < 0.55 && !(c.spot === CAT_ON_SEAT && this.seatTaken())) { this.catSettle(true); return; }
		for (let i = 0; i < 6; i++) {
			const k = Math.floor(hash(++c.n, 91) * list.length) % list.length;
			if (k === c.spot || (k === CAT_ON_SEAT && this.seatTaken() && !this.up.includes('sofa'))) continue;
			this.catGo(k);
			return;
		}
		this.catSettle();
	}
	private catGo(k: number, wait?: CatSpot) {
		const c = this.cat, old = wait || !this.cat.waits ? catSpots(this.up)[c.spot] : CAT_WAITS;
		c.spot = k;
		const to = this.catSpot();
		c.sleep = false;
		if (this.input.reducedMotion) { c.gx = to.gx; c.gy = to.gy; c.h = to.h ?? 0; c.path = []; c.jump = null; this.catSettle(); return; }
		const ground = to.floor ?? to;
		// з меблів спершу зістрибує
		const from = c.h > 0 ? old?.floor ?? { gx: c.gx, gy: c.gy } : { gx: c.gx, gy: c.gy };
		c.path = findPath(from, { gx: ground.gx, gy: ground.gy }, this.up);
		if (c.h > 0) this.catJump({ ...from, h: 0 });
	}
	private catJump(to: G & { h: number }) {
		const c = this.cat;
		if (Math.abs(to.gx - c.gx - (to.gy - c.gy)) > 0.05) c.left = to.gx - c.gx - (to.gy - c.gy) < 0;
		c.jump = { from: { gx: c.gx, gy: c.gy, h: c.h }, to, k: 0 };
	}
	private catSettle(sleep?: boolean) {
		const c = this.cat, sp = this.catSpot(), r = hash(++c.n, 7);
		const late = this.input.hour >= 21 || this.input.hour < 8;
		c.sleep = !c.waits && !!sp.sleep && (sleep ?? r < (late ? 0.8 : 0.4));
		c.left = !!sp.left;
		c.until = this.t + (c.sleep ? 35 + r * 45 : 9 + r * 14);
	}
	/** Де й у якій позі малювати: null — кота в кадрі нема. */
	private catAt(): { x: number; y: number; rows: string[]; left: boolean; depth: number; air: number } | null {
		const st = this.input.still;
		if (st) {
			if (!st.cat) return null;
			const p = at(st.cat.gx, st.cat.gy, st.cat.h ?? 0);
			return { x: Math.round(p.x), y: Math.round(p.y), rows: CAT[st.cat.pose], left: !!st.cat.left, depth: st.cat.gx + st.cat.gy + (st.cat.h ? 1.2 : 0), air: st.cat.h ?? 0 };
		}
		if (!this.input.cat) return null;
		const c = this.cat, sp = this.catSpot(), t = this.t;
		let pose: CatPose;
		const purr = t - this.pettedAt < 3;
		if (c.jump) pose = 'jump';
		else if (c.path.length) pose = (['walk1', 'walk2', 'walk3', 'walk4'] as const)[Math.floor(c.walk / 0.16) % 4];
		else if (purr) pose = 'blink';
		else if (c.sleep) pose = Math.sin(t * 1.7) > 0 ? 'sleep' : 'sleep2';
		else {
			// сидить: хвіст ворушиться, кліпає, часом умивається
			const u = t % 11;
			if (!c.waits && u > 6 && u < 8.6) pose = Math.floor(t * 3) % 2 ? 'lick' : 'blink';
			else if (t % 3.7 < 0.16) pose = 'blink';
			else pose = Math.sin(t * 2.1) > 0.55 ? 'sit2' : 'sit';
		}
		const p = at(c.gx, c.gy, c.h);
		const high = c.h > 0 || c.jump;
		return { x: Math.round(p.x), y: Math.round(p.y), rows: CAT[pose], left: c.left, depth: Math.max(c.gx + c.gy, high ? sp.depth ?? 0 : 0), air: c.jump ? c.h : 0 };
	}
	private catBox(): Rect {
		const c = this.catAt()!, w = c.rows[0].length;
		return { l: c.x - w / 2 - 2, r: c.x + w / 2 + 2, t: c.y - c.rows.length - 2, b: c.y + 3 };
	}
	private drawCat(c: NonNullable<ReturnType<Office['catAt']>>) {
		const { rows } = c, w = rows[0].length, h = rows.length;
		const x0 = c.x - Math.round(w / 2), y0 = c.y - h + 1;
		if (!c.air) this.poly([{ x: c.x - w / 2, y: c.y + 1 }, { x: c.x, y: c.y - 2 }, { x: c.x + w / 2 + 1, y: c.y + 1 }, { x: c.x, y: c.y + 4 }], 'rgba(60,30,15,.28)');
		const at = (x: number, y: number) => rows[y]?.[c.left ? w - 1 - x : x] ?? '.';
		for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) {
			const ch = at(x, y);
			// обводка — лише навколо силуету, як у людей
			const col = ch !== '.' ? CAT_PALETTE[ch] : at(x - 1, y) !== '.' || at(x + 1, y) !== '.' || at(x, y - 1) !== '.' || at(x, y + 1) !== '.' ? CAT_PALETTE.outline : null;
			if (col) this.px(x0 + x, y0 + y, 1, 1, col);
		}
		const purr = this.t - this.pettedAt;
		if (this.input.still) return;
		if (purr < 3) this.emote(EMOTE.heart, c.x, y0 - 12 - Math.round(Math.min(1, purr) * 2), '#e0414f');
		else if (this.cat.sleep && this.t % 6 < 2.4) {
			// «z» над сплячим: дрібні, без віконця, щоб не сперечались з емоціями людей
			const k = Math.floor((this.t % 6) / 0.8), zx = c.x + (c.left ? -8 : 8);
			for (let i = 0; i <= k; i++) { const x = zx + i * 3, y = y0 - 1 - i * 5; for (const [dx, dy] of [[0, 0], [1, 0], [2, 0], [1, 1], [0, 2], [1, 2], [2, 2]]) this.px(x + dx, y + dy, 1, 1, '#ffffff'); }
		}
	}

	/* ─────────── персонажі ─────────── */
	/** Ноги спрайта в цілих пікселях арту: тіло, тінь, емоція, підпис і бабл рухаються одним кроком, а не «пливуть» окремо. */
	private feet(k: SpriteId): P {
		const c = this.pos[k], p = s(c.gx, c.gy);
		return { x: Math.round(p.x), y: Math.round(p.y) };
	}

	/** На порозі людина проявляється (або тане) і видна лише крізь дверний проріз — заходить у двері, а не зʼявляється з повітря. */
	private sprite(k: SpriteId, vis = 1) {
		const o = this.o, clip = this.pos[k].gx < 0.05;
		if (vis >= 1 && !clip) return this.figure(k);
		o.save();
		o.globalAlpha = vis;
		if (clip) {
			o.beginPath();
			for (const q of [DOORWAY, APRON]) { o.moveTo(q[0].x, q[0].y); for (const pt of q.slice(1)) o.lineTo(pt.x, pt.y); o.closePath(); }
			o.clip();
		}
		this.figure(k);
		o.restore();
	}

	/** Сонна спина за столом: голова в плечах, а часом хилиться ще нижче — куняє. */
	private slump(rows: string[], tired: boolean, k: SpriteId): string[] {
		if (!tired) return rows;
		const n = Math.sin(this.t * 0.8 + k.length * 1.9) > 0.35 ? 3 : 1;
		const neck = 13, gap = '.'.repeat(SPRITE_W);
		return [...Array<string>(n).fill(gap), ...rows.slice(0, neck - n + 1), ...rows.slice(neck + 1)];
	}

	private figure(k: SpriteId) {
		const c = this.pos[k];
		const p = this.feet(k);
		const moving = Math.abs(c.tx - c.gx) > 0.01 || Math.abs(c.ty - c.gy) > 0.01;
		const role = k === 'client' ? null : (k as Role);
		const status = role ? this.input.agents[role].status : 'idle';
		const burn = role ? this.input.agents[role].burnout : 0;
		// Як у Stardew: на місці людина стоїть спокійно, рухаються лише ноги під час ходьби.
		const bob = 0;
		// Сидить: за столом — спиною до нас (ноги ховає спинка крісла), у кріслі біля вікна — обличчям, з ноутом.
		const near = (q: { gx: number; gy: number }) => Math.hypot(c.gx - q.gx, c.gy - q.gy) < 0.05;
		const atDesk = !!role && !moving && near(SPOTS[role].desk);
		const inArm = !!role && !moving && near(ARMCHAIR);
		const onChair = !moving && !!this.input.still?.chair?.includes(k);
		const sit = atDesk ? 3 : inArm ? 1 : onChair ? 1 : 0;

		const x = Math.round(p.x - SPRITE_W / 2), y = Math.round(p.y - SPRITE_H) + bob + sit;
		if (!sit) this.poly([{ x: p.x, y: p.y - 3 }, { x: p.x + 8, y: p.y }, { x: p.x, y: p.y + 3 }, { x: p.x - 8, y: p.y }], 'rgba(60,30,15,.28)');
		const cs = k === 'client' ? clientSprite(this.input.client.gender, this.input.client.look) : null;
		const pal: Record<string, string> = cs ? cs.pal : PALETTE[k];
		// крок — від пройденої відстані, а не від годинника: ноги не ковзають і не «біжать на місці»
		const legs = (cs ? cs.legs : LEGS[k])[moving && !c.wait ? Math.floor((c.walk ?? 0) / 0.36) % 2 : 0];
		const blink = Math.sin(this.t * 1.1 + k.length * 2.1) > 0.985;
		const face = cs ? cs.face : FACE[k];
		const body = withFace(cs ? cs.body : BODY[k], face, this.expr(k, blink));
		// клієнт на порозі — за столами обертаються
		const turned = atDesk && this.t - this.noticeAt < 1.5;
		const tired = this.input.vibe === 'tired' && !!role;
		const rows = atDesk && !turned ? this.slump(BACK[role!].slice(0, 21), tired, k) : turned ? body.slice(0, 21) : inArm ? body.slice(0, 21) : onChair ? body : body.concat(legs);
		const filled = (rx: number, ry: number) => ry >= 0 && ry < rows.length && rx >= 0 && rx < SPRITE_W && rows[ry][rx] !== '.';
		// обводка: темний колір навколо силуету
		// спинка офісного крісла визирає з-за плечей
		if (onChair) { this.px(x, y + 9, 16, 9, '#151a22'); this.px(x + 1, y + 10, 14, 7, '#b9bff2'); this.px(x + 1, y + 10, 14, 1, '#e2e5ff'); }
		this.o.fillStyle = pal.outline;
		for (let ry = -1; ry <= rows.length; ry++) for (let rx = -1; rx <= SPRITE_W; rx++) {
			if (filled(rx, ry)) continue;
			if (filled(rx - 1, ry) || filled(rx + 1, ry) || filled(rx, ry - 1) || filled(rx, ry + 1)) this.o.fillRect(x + rx, y + ry, 1, 1);
		}
		rows.forEach((row, ry) => {
			for (let rx = 0; rx < row.length; rx++) {
				const ch = row[rx];
				if (ch === '.') continue;
				const col = pal[ch];
				if (!col) continue;
				this.o.fillStyle = col;
				this.o.fillRect(x + rx, y + ry, 1, 1);
			}
		});
		if (inArm) {
			// ноутбук на колінах: кришкою до нас
			this.px(x + 3, y + 15, 10, 6, '#c9ced6');
			this.px(x + 3, y + 15, 10, 1, '#eef1f5');
			this.px(x + 7, y + 17, 2, 2, '#f6f8fb');
			this.px(x + 2, y + 21, 12, 1, '#8f96a0');
		}
		const st = this.input.still;
		if (st?.party) this.partyHat(x, y + (k === 'client' ? 1 : 0), k);
		if (st?.mic === k) {
			// мікрофон у правій руці, біля рота
			this.px(x + 14, y + 12, 1, 6, '#2a2a30');
			this.px(x + 13, y + 9, 3, 3, '#9aa0b4');
			this.px(x + 13, y + 9, 1, 1, '#e2e5ff');
		}
		if (st?.stickers === k) for (const [sx, sy, col] of [[5, 1, '#ffe27a'], [10, 4, '#ff9fc4'], [3, 16, '#9fe0a0'], [10, 18, '#ffe27a'], [7, 21, '#9fd0ff']] as const) {
			this.px(x + sx, y + sy, 3, 3, col);
			this.px(x + sx, y + sy + 2, 3, 1, 'rgba(0,0,0,.15)');
		}
		if (onChair) {
			// сидіння на колінах, газліфт і хрестовина з коліщатами
			this.px(x, y + 21, 16, 4, '#151a22');
			this.px(x + 1, y + 21, 14, 2, '#b9bff2');
			this.px(x + 1, y + 23, 14, 1, '#7f86d6');
			this.px(x + 7, y + 25, 2, 3, '#5f6578');
			this.px(x + 2, y + 28, 12, 1, '#5f6578');
			for (const wx of [1, 7, 13]) this.px(x + wx, y + 29, 2, 2, '#151a22');
			// лінії швидкості позаду крісла
			for (const [dx, dy, w] of [[-12, 14, 6], [-15, 18, 8], [-11, 22, 5]] as const) this.px(x + dx, y + dy, w, 1, 'rgba(255,248,230,.85)');
		}
		let emote: keyof typeof EMOTE | null = null;
		if (st?.emote && k in st.emote) emote = st.emote[k] ?? null;
		else if (role && this.input.gptFor === role) emote = 'gpt';
		else if (status === 'thinking') emote = 'think';
		else if (burn >= 80) emote = 'tired';
		else if (k === 'client' && this.clientAngry) emote = 'angry';
		// тривога й темрява — без жартів над головами
		if (role && !st && emote !== 'gpt' && !this.input.alert && !this.dark) {
			const slot = (this.t + ROLES.indexOf(role) * 3.7) % 11;
			if (this.t - this.noticeAt < 1.5) emote = 'bang';
			else if (tired && slot < 2.4) emote = 'zzz';
			else if (this.input.vibe === 'fresh' && slot < 1.8) emote = 'note';
		}
		const EMOTE_COL: Partial<Record<keyof typeof EMOTE, string>> = { gpt: C.gptDk, tired: '#5a6a88', angry: '#d8433a', heart: '#e0414f', note: '#3f4f9a', zzz: '#5a6a88', laugh: '#e0a43a', bang: '#d8433a' };
		// хто говорить, того і так видно за баблом: значок над головою ліз би під нього
		if (role && !st && this.input.speaking.includes(role)) emote = null;
		if (emote) this.emote(EMOTE[emote], p.x, y - 11 - (st?.party ? 6 : 0), EMOTE_COL[emote] ?? '#3a2a20');
		if (burn >= 65 && emote !== 'bang') {
			const cy = y - 3 + Math.round(Math.sin(this.t * 1.5) * 0.8);
			this.px(p.x + 6, cy, 6, 2, 'rgba(110,115,140,.8)');
			this.px(p.x + 7, cy - 1, 4, 1, 'rgba(110,115,140,.8)');
			if (Math.floor(this.t * 2) % 2) this.px(p.x + 8, cy + 3, 1, 2, 'rgba(140,180,230,.9)');
		}
	}

	/**
	 * Обличчя за станом: говорить — рот рухається, втомлений — повіки донизу, вигорає — сумний,
	 * висока мораль — усміхається; клієнт — за настроєм. Кліпають усі, крім тих, хто спить.
	 */
	private expr(k: SpriteId, blink: boolean): Expr {
		const forced = this.input.still?.expr?.[k];
		if (forced) return blink && forced !== 'sleep' && forced !== 'happy' && forced !== 'laugh' ? 'closed' : forced;
		if (this.input.alert) return blink ? 'closed' : 'neutral';
		const talking = this.input.speaking.includes(k === 'client' ? 'client' : k);
		const mouth = talking && Math.floor(this.t * 5) % 2 === 0;
		let base: Expr = 'neutral';
		if (k === 'client') {
			const m = this.input.clientMood;
			base = m === undefined ? 'neutral' : m < 40 ? 'angry' : m < 60 ? 'neutral' : 'happy';
		} else {
			const a = this.input.agents[k];
			if (this.input.gptFor === k || this.t - this.noticeAt < 1.5) base = 'surprised';
			else if (a.burnout >= 80) base = 'tired';
			else if (a.burnout >= 65) base = 'sad';
			else if (this.input.vibe === 'tired') base = 'tired';
			else if ((a.morale ?? 50) >= 70 || this.input.vibe === 'fresh') base = 'happy';
		}
		if (mouth) return base === 'happy' ? 'laugh' : 'talk';
		if (blink && base !== 'happy') return 'closed';
		return base;
	}

	/** Святковий ковпак у смужку. */
	private partyHat(x: number, y: number, k: SpriteId) {
		const col = ({ strategist: ['#5ee6c8', '#1f8f7a'], copywriter: ['#ff9fc4', '#c4486a'], designer: ['#ffd27a', '#e0a43a'], client: ['#9fd0ff', '#3f6fae'] } as const)[k];
		const cx = x + 8, top = y - 7;
		for (let i = 0; i < 7; i++) {
			const hw = Math.floor(i / 2);
			this.px(cx - hw - 1, top + i, hw * 2 + 2, 1, i % 3 === 1 ? col[1] : col[0]);
		}
		this.px(cx - 1, top - 2, 2, 2, '#fffdf2');
	}

	private confetti() {
		for (let i = 0; i < 160; i++) {
			const x = 40 + hash(i, 71) * 280, y = 30 + hash(i, 72) * 200;
			const flat = hash(i, 73) > 0.5;
			this.px(x, y, flat ? 2 : 1, flat ? 1 : 2, C.bulb[i % C.bulb.length]);
		}
	}

	private emote(map: string[], cx: number, top: number, col: string) {
		const x0 = Math.round(cx - 4.5), y0 = Math.round(top - 1);
		this.px(x0 - 1, y0 - 1, 11, 11, '#3a2a20');
		this.px(x0, y0, 9, 9, '#fffdf2');
		this.px(x0 + 3, y0 + 9, 3, 1, '#fffdf2');
		this.px(x0 + 4, y0 + 10, 1, 1, '#3a2a20');
		map.forEach((row, ry) => { for (let rx = 0; rx < row.length; rx++) if (row[rx] === 'x') this.px(x0 + 1 + rx, y0 + 1 + ry, 1, 1, col); });
	}

	private gptPoint(r: Role): P {
		const d = DESKS[r];
		return at(d.gx + 0.7, d.gy + 0.4, DESK_H + 30 + Math.round(Math.sin(this.t * 2) * 1.5));
	}

	private gptHologram(r: Role) {
		const p = this.gptPoint(r);
		this.o.globalAlpha = 0.85 + Math.sin(this.t * 8) * 0.08;
		this.px(p.x - 7, p.y - 6, 14, 11, C.gptDk);
		this.px(p.x - 6, p.y - 5, 12, 9, C.gpt);
		this.px(p.x - 4, p.y - 3, 2, 2, C.gptDk); this.px(p.x + 2, p.y - 3, 2, 2, C.gptDk);
		this.px(p.x - 3, p.y + 1, 6, 1, C.gptDk);
		this.o.globalAlpha = 0.28;
		this.poly([{ x: p.x - 5, y: p.y + 5 }, { x: p.x + 5, y: p.y + 5 }, { x: p.x + 2, y: p.y + 17 }, { x: p.x - 2, y: p.y + 17 }], C.gpt);
		this.o.globalAlpha = 1;
	}

	private get labelSize() { return Math.max(10, Math.min(13, 4 * this.S)); }

	/** Де стоять підписи: під ногами, а якщо двоє поруч — нижчий ще нижче, щоб обидва читались. */
	private tags(): { who: SpriteId; name: string; vis: number; box: Rect }[] {
		const fs = this.labelSize;
		this.ctx.font = `${fs}px Tiny5, Onest, system-ui, sans-serif`;
		const out: { who: SpriteId; name: string; vis: number; box: Rect }[] = [];
		// Хто за дверима — без підпису; на порозі підпис тане разом з людиною. Клієнт підписаний, лише коли став: дорогою він минає інших.
		const seen = (Object.keys(this.pos) as SpriteId[]).filter((k) => doorVis(this.pos[k]) > 0 && !(k === 'client' && this.pos.client.path?.length));
		for (const [who, p] of seen.map((k) => [k, this.feet(k)] as const).sort((a, b) => a[1].y - b[1].y)) {
			const name = who === 'client' ? 'Клієнт' : ROLE_NAME[who];
			const w = this.ctx.measureText(name).width + 10, x = this.TX + p.x * this.S;
			const box = { l: x - w / 2, r: x + w / 2, t: this.TY + (p.y + 7) * this.S - fs * 0.75, b: 0 };
			for (const o of out) if (box.l < o.box.r && box.r > o.box.l && box.t < o.box.b + 1 && box.t + fs * 1.5 > o.box.t) box.t = o.box.b + 1;
			box.b = box.t + fs * 1.5;
			out.push({ who, name, vis: doorVis(this.pos[who]), box });
		}
		return out;
	}

	/** Підписи — уже в екранних пікселях, чітким шрифтом. */
	private labels() {
		const c = this.ctx;
		c.setTransform(this.DPR, 0, 0, this.DPR, 0, 0);
		c.textAlign = 'center';
		c.textBaseline = 'middle';
		for (const { name, vis, box } of this.tags()) {
			c.globalAlpha = vis;
			c.fillStyle = 'rgba(30,20,16,.82)';
			c.beginPath();
			c.roundRect(box.l, box.t, box.r - box.l, box.b - box.t, 3);
			c.fill();
			c.fillStyle = '#fbefd9';
			c.fillText(name, (box.l + box.r) / 2, (box.t + box.b) / 2 + 0.5);
		}
		c.globalAlpha = 1;
	}
}
