import { safeEqual } from './auth';
import { ledger } from './ledger';
import { briefsLeft, limitConfig, openLimits } from './limits';
import { log } from './log';
import { AnthropicModel } from './model/anthropic';
import { FakeModel } from './model/fake';
import { FakeImages, GeminiImages, IMAGE_MODEL } from './model/images';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Access, GameState } from '$lib/types';
import { Game, newGame, seedOf } from './game/game';
import { kbStats } from './game/kb';
import type { Models } from './game/run';
import type { ModelClient } from './model/client';
import type { ImageModel } from './model/images';

/**
 * Кожен гравець — своя гра (сейв <DATA_DIR>/players/<id>.json), гравця впізнаємо за cookie.
 * Модель, картинки, база знань, архів і рахунки API — спільні на сервер.
 * Ключі Claude і Gemini лише в змінних оточення; без ключа — підставна модель (позначка «демо»).
 */
let shared: { model: ModelClient; images: ImageModel; dataDir: string; models: Models; paceMs: number } | null = null;
/** seen — коли гравець востаннє щось робив (не просто тримав відкриту вкладку). */
const games = new Map<string, { g: Game; seen: number }>();
/** Стільки ігор тримаємо в памʼяті; решта чекає у своїх файлах. */
const KEEP_GAMES = 300;
/** Гравець пішов посеред брифу — за пів години його місце звільняється для інших. */
const IDLE_MS = 30 * 60_000;

function boot() {
	if (shared) return shared;
	const env = process.env;
	const key = env.ANTHROPIC_API_KEY?.trim();
	const gkey = env.GEMINI_API_KEY?.trim();
	shared = {
		model: key ? new AnthropicModel(key) : new FakeModel({ delayMs: [Number(env.DEMO_MIN_MS ?? 900), Number(env.DEMO_MAX_MS ?? 1800)] }),
		images: gkey ? new GeminiImages(gkey, env.IMAGE_MODEL ?? IMAGE_MODEL) : new FakeImages(),
		dataDir: env.DATA_DIR ?? './data',
		models: {
			agent: env.AGENCY_MODEL ?? 'claude-sonnet-5-5',
			creative: env.CREATIVE_MODEL ?? 'claude-opus-5-5',
			// Дві короткі репліки на кожні три ідеї: дорога модель тут зайва.
			review: env.REVIEW_MODEL ?? env.GPT_MODEL ?? 'claude-haiku-4-5',
			client: env.CLIENT_MODEL ?? 'claude-sonnet-5-5',
			gpt: env.GPT_MODEL ?? 'claude-haiku-4-5'
		},
		// Кожен крок команди триває щонайменше стільки — щоб встигати читати бабли й прогрес.
		paceMs: Number(env.PACE_MS ?? 6500)
	};
	openLimits(shared.dataDir);
	log('info', 'start', { mode: key ? 'claude' : 'demo', images: gkey ? 'gemini' : 'demo', data: shared.dataDir, admin: !!env.ADMIN_TOKEN, limits: limitConfig() });
	return shared;
}

/** Ідентифікатор гравця: лише латиниця, цифри й дефіс. */
export const validPlayer = (p: string | undefined): p is string => !!p && /^[a-z0-9-]{8,40}$/.test(p);

const saveOf = (id: string) => join(boot().dataDir, 'players', `${id}.json`);
const playing = (g: Game) => {
	const run = g.state.activeRun ? g.run(g.state.activeRun) : undefined;
	return !!run && run.state.phase !== 'done' && run.state.phase !== 'failed';
};

/** Скільки брифів зараз іде на сервері. Кинуті відкритими не рахуємо: інакше шестеро, що пішли спати, закрили б гру всім. */
export function activeRuns(now = Date.now()): number {
	let n = 0;
	for (const e of games.values()) if (now - e.seen < IDLE_MS && playing(e.g)) n++;
	return n;
}

function open(player: string): { g: Game; seen: number } {
	const id = validPlayer(player) ? player : 'main';
	let e = games.get(id);
	if (!e) {
		const g = new Game({ ...boot(), player: id, saveFile: saveOf(id), activeRuns: () => activeRuns() });
		e = { g, seen: Date.now() };
		log('info', 'player_load', { player: id, day: g.state.day, money: g.state.money });
		for (const [k, old] of games) {
			if (games.size < KEEP_GAMES) break;
			if (!playing(old.g)) games.delete(k);
		}
	} else games.delete(id);
	// Знову в кінець: першими з памʼяті йдуть ті, хто давно не заходив.
	games.set(id, e);
	return e;
}

/** Гра для дії гравця: якщо її ще не було — створюється. */
export function app(player = 'main'): Game {
	const e = open(player);
	e.seen = Date.now();
	return e.g;
}

/** Гра для перегляду: лише та, що вже є (у памʼяті чи у файлі). Боти, які просто відкрили сторінку, нічого не створюють. */
export function peek(player: string): Game | null {
	return games.has(player) || (validPlayer(player) && existsSync(saveOf(player))) ? open(player).g : null;
}

/** Нова гра напоказ, без сейва. Зерно від гравця — ті самі брифи він побачить і після першої дії. */
export function preview(player: string): GameState {
	return { ...newGame(seedOf(player)), ledger: ledger(boot().dataDir) };
}

export function access(player: string, owner: boolean): Access {
	return { owner, briefsLeft: briefsLeft(player, owner, boot().model.demo) };
}

/** Усе, що сторінка отримує на старті: і для +page.server.ts, і для GET /api/game. */
export async function pageData({ pid, owner }: { pid: string; owner: boolean }) {
	const s = boot();
	return {
		game: peek(pid)?.view() ?? preview(pid),
		demo: s.model.demo,
		imagesDemo: s.images.demo,
		kb: await kbStats(s.dataDir),
		access: access(pid, owner)
	};
}

/** Чи бачить гравець картинки цього брифу: він зараз його або вже в портфоліо. Імена брифів легко вгадати. */
export function ownsRun(player: string, run: string): boolean {
	const g = peek(player);
	return !!g && (!!g.run(run) || JSON.stringify(g.state.history).includes(`/api/images/${run}/`));
}

/** Тіло запиту як обʼєкт. Биті, завеликі чи дивні дані (null, масив, рядок) — порожній обʼєкт, а не помилка 500. */
export async function readBody(request: Request): Promise<Record<string, unknown>> {
	const j: unknown = await request.json().catch(() => null);
	return j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : {};
}

/** Доступ до логів, архіву й бази знань: Bearer ADMIN_TOKEN. Без змінної — закрито. */
export function isAdmin(req: Request): boolean {
	const t = process.env.ADMIN_TOKEN?.trim();
	if (!t || t.length < 16) return false;
	return safeEqual(req.headers.get('authorization') ?? '', `Bearer ${t}`);
}
