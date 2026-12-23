import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEADLINE_DAY, ROLES, START_MONEY, UPGRADES, UPGRADE_COST, tierOf, type Brief, type ClientVerdict, type Vibe } from '$lib/types';
import { energyOf, vibeOf } from '$lib/picks';

/**
 * Баланс: справжня гра з підставною моделлю, кілька способів грати, багато зерен. Диск і лог вимкнені заради швидкості,
 * час заморожений — від нього залежать номери брифів, а від номерів усе випадкове. Пороги й ціни в types.ts міняти лише разом із цим файлом.
 * BALANCE_OUT=<файл> npx vitest run src/lib/server/game/balance.test.ts — таблиця результатів.
 */
vi.mock('../log', () => ({ log: () => undefined, errFields: () => ({}) }));
vi.mock('./journal', async (o) => ({ ...(await o<typeof import('./journal')>()), appendJournal: () => undefined, clearJournals: () => undefined, pruneJournals: () => undefined }));
import { resetLedgerCache } from '../ledger';
import type { CallOptions, ModelClient, RequestParams } from '../model/client';
import { chance } from './chance';
import { Game, dailyCost, newGame } from './game';

const GAMES = 40;
/** Два тижні — на них і перевіряємо; довше (BALANCE_DAYS) — лише щоб глянути таблицю. */
const DAYS = Number(process.env.BALANCE_DAYS) || 14;
const dir = mkdtempSync(join(tmpdir(), 'balance-'));
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); resetLedgerCache(dir); });
afterAll(() => { vi.useRealTimers(); rmSync(dir, { recursive: true, force: true }); });

const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const model: ModelClient = {
	name: 'sim', demo: true,
	call: async (_: RequestParams, o: CallOptions) => { const text = JSON.stringify(o.fake()); return { content: [{ type: 'text', text }], text, stopReason: 'end_turn', model: 'sim', usage } as never; }
};
/** Картинка на гроші й репутацію не впливає: малюнок не вийшов, бриф іде далі. */
const images = { demo: true, generate: async () => { throw new Error('без картинок'); } };

interface Way {
	name: string;
	/** Котрий бриф узяти; 'own' — лише власні. */
	brief?: (inbox: Brief[]) => Brief;
	own?: boolean;
	picks: (v: ClientVerdict, seed: string) => number[];
	/** Коли дати вихідний, окрім випадків, коли без нього гра бриф не дає. */
	rest: (g: Game) => boolean;
	/** Що робить уранці. */
	morning?: (g: Game) => void;
}

const every = (v: ClientVerdict) => v.demands.map((_, i) => i).filter((i) => i !== v.clash?.[1]);
/** Рівно стільки, скільки обовʼязково, і по змозі без кринжових. sharp — як часто гравець їх упізнає: гра їх не підписує. */
const least = (sharp: number) => (v: ClientVerdict, seed: string) => {
	const bad = (i: number) => v.cringe!.includes(i) === chance(`${seed}:eye:${i}`) < sharp;
	const order = v.demands.map((_, i) => i).sort((a, b) => Number(bad(a)) - Number(bad(b)) || a - b);
	const out: number[] = [];
	const free = (i: number) => !out.includes(i) && !(v.clash?.includes(i) && v.clash.some((x) => out.includes(x)));
	if (v.need && v.by) for (const who of [0, 1]) out.push(order.find((i) => v.by![i] === who && free(i))!);
	// Клієнт затявся: одну страшну доведеться взяти. Гравець пробує ту, що схожа найбільше.
	if (v.needCringe) { const i = [...order].reverse().find(free); if (i !== undefined && !(v.by && out.length >= v.need! && out.some(bad))) out.push(i); }
	for (const i of order) if (out.length < v.need! && free(i)) out.push(i);
	return out.slice(0, Math.max(v.need!, v.by ? 2 : 0)).sort((a, b) => a - b);
};
const top = (inbox: Brief[]) => inbox.reduce((a, b) => (b.fee > a.fee ? b : a));
const low = (inbox: Brief[]) => inbox.reduce((a, b) => (b.fee < a.fee ? b : a));
const worst = (g: Game) => Math.max(...ROLES.map((r) => g.state.burnout[r]));
const vibe = (g: Game): Vibe => vibeOf(g.state.morale, g.state.burnout);
/** Хтось на межі: тягнути далі видно, що не можна. */
const spent = (g: Game) => worst(g) >= 85;
const never = () => false;
/** Спершу кіт, похвала й піца, а вихідний — якщо й після них не бадьорі. */
const care = (g: Game) => {
	g.perk('cat');
	for (const r of ROLES) if (g.state.burnout[r] <= 60) g.perk('praise', r);
	if (vibe(g) !== 'fresh') g.perk('pizza');
};
/** Грошей на вихідний вистачає: до дня інвестора — щоб після нього лишилось більше за старт, потім — щоб не сісти на нуль. */
const spare = (g: Game) => g.state.money - dailyCost(g.state) > (g.state.investorOk ? dailyCost(g.state) : START_MONEY);
const tired = (g: Game) => vibe(g) !== 'fresh' && spare(g);
const FORM = { business: 'Майстерня велосипедів', goals: 'більше людей навесні', wishes: 'з гумором', competitors: 'усі', usp: 'лагодимо при вас' };

const WAYS = {
	all: { name: 'Бере всі правки', picks: every, rest: spent },
	least: { name: 'Бере мінімум', picks: least(1), rest: spent },
	care: { name: 'Мінімум і дбає про команду', picks: least(1), rest: tired, morning: care },
	office: { name: 'Дбає і купує все в офіс', picks: least(1), rest: tired, morning: (g) => { care(g); for (const u of UPGRADES) if (!g.state.upgrades?.includes(u) && g.state.money - UPGRADE_COST[u] > START_MONEY) g.buy(u); } },
	eye: { name: 'Дбає, кринжові впізнає у 8 з 10', picks: least(0.8), rest: tired, morning: care },
	guess: { name: 'Дбає, але правки бере навмання', picks: least(0.5), rest: tired, morning: care },
	never: { name: 'Мінімум, без вихідних', picks: least(1), rest: never },
	own: { name: 'Лише свої брифи', own: true, picks: every, rest: spent },
	cheap: { name: 'Найдешевший бриф щодня', brief: low, picks: least(1), rest: spent }
} satisfies Record<string, Way>;

interface Played { over: string | null; investor: boolean; day: number; at: Record<number, { money: number; rep: number }>; ideas: Record<string, number>; briefs: number; rests: number; vibes: Record<Vibe, number> }

function open(seed: number): Game {
	vi.setSystemTime(1.8e12 + seed * 86_413_007);
	const g = new Game({ dataDir: dir, saveFile: join(dir, 'save.json'), player: 'sim', model, images: images as never, models: { agent: 'a', review: 'r', client: 'c', gpt: 'g' } });
	// Ні сейва, ні архіву: лише правила.
	Object.assign(g, { save: () => undefined, archive: () => undefined });
	g.state = newGame(seed * 7919 + 1);
	return g;
}

async function play(way: Way, seed: number, days = DAYS): Promise<Played> {
	const g = open(seed);
	const s = () => g.state;
	const out: Played = { over: null, investor: false, day: 1, at: {}, ideas: { alive: 0, crippled: 0, dead: 0 }, briefs: 0, rests: 0, vibes: { fresh: 0, normal: 0, tired: 0 } };
	const mark = () => { out.at[s().day] = { money: s().money, rep: s().reputation }; };
	mark();
	while (!s().over && s().day < days) {
		if (s().ask) g.answer(true);
		way.morning?.(g);
		const blocked = g.burnedOut().length || s().sick?.length;
		if (blocked || way.rest(g)) {
			g.rest();
			out.rests++;
			mark();
			continue;
		}
		const { run, error } = g.start(way.own ? { custom: FORM } : { briefId: (way.brief ?? top)(s().inbox).id });
		if (!run) throw new Error(error);
		out.briefs++;
		for (const t = performance.now(); run.state.phase !== 'done'; ) {
			if (performance.now() - t > 5000) throw new Error(`завис: ${way.name}, зерно ${seed}, ${run.state.phase} ${JSON.stringify([run.state.status, run.state.event, run.state.agents, run.state.log.slice(-2)])}`);
			const p = run.state.phase;
			if (p.startsWith('pick_')) run.decide({ action: 'pick', index: 0 });
			else if (p === 'player_core' || p === 'player_content') run.decide({ action: 'submit' });
			else if (run.state.brief.custom && (p === 'client_core' || p === 'client_content')) run.decide({ action: 'continue' });
			else if (p.startsWith('client_decision')) {
				const v = run.state.verdicts.at(-1)!;
				const no = run.decide(v.verdict === 'ok' ? { action: 'continue' } : { action: 'retry', picks: way.picks(v, `${run.id}:${v.stage}:${v.round}`) });
				if (no && !/не чекає/.test(no)) throw new Error(`${no} ${JSON.stringify(v)}`);
			}
			await new Promise((r) => setImmediate(r));
		}
		for (const v of run.state.verdicts) if (v.vibe) out.vibes[v.vibe]++;
		if (run.state.result!.ideaState) out.ideas[run.state.result!.ideaState]++;
		mark();
	}
	return { ...out, over: s().over, investor: s().investorOk, day: s().day };
}

const median = (a: number[]) => { const b = [...a].sort((x, y) => x - y); return b.length ? (b[(b.length - 1) >> 1] + b[b.length >> 1]) / 2 : NaN; };
/** Програні ігри лишаються з тим, на чому програли: інакше медіана рахувала б лише тих, хто вижив. */
const then = (p: Played, day: number) => p.at[day] ?? p.at[Math.max(...Object.keys(p.at).map(Number))];

function table(res: Record<string, Played[]>) {
	const pct = (n: number, of: number) => `${Math.round((100 * n) / Math.max(1, of))}%`;
	const uk = (n: number) => Math.round(n).toLocaleString('uk-UA').replace(/\s/g, ' ');
	const rows = Object.entries(res).map(([k, ps]) => {
		const sum = (f: (p: Played) => number) => ps.reduce((n, p) => n + f(p), 0);
		const ideas = sum((p) => p.ideas.alive + p.ideas.crippled + p.ideas.dead), seen = sum((p) => p.vibes.fresh + p.vibes.normal + p.vibes.tired);
		const m = (d: number, f: 'money' | 'rep') => median(ps.map((p) => then(p, d)[f]));
		return `| ${(WAYS as Record<string, Way>)[k]?.name ?? k} | ${pct(ps.filter((p) => p.investor).length, ps.length)} | ${pct(ps.filter((p) => p.over === 'bankrupt').length, ps.length)} | ${uk(m(DEADLINE_DAY, 'money'))} | ${m(8, 'rep')} | ${m(14, 'rep')} (рів. ${tierOf(m(14, 'rep'))}) |${DAYS > 14 ? ` ${m(DAYS, 'rep')} (рів. ${tierOf(m(DAYS, 'rep'))}) |` : ''} ${uk(m(DAYS, 'money'))} | ${pct(sum((p) => p.ideas.alive), ideas)} / ${pct(sum((p) => p.ideas.crippled), ideas)} / ${pct(sum((p) => p.ideas.dead), ideas)} | ${(sum((p) => p.rests) / ps.length).toFixed(1)} | ${pct(sum((p) => p.vibes.fresh), seen)} / ${pct(sum((p) => p.vibes.normal), seen)} / ${pct(sum((p) => p.vibes.tired), seen)} |`;
	});
	return ['| Як грає | Інвестор | Банкрут | Гроші, день 8 | Репутація, день 8 | день 14 |' + (DAYS > 14 ? ` день ${DAYS} |` : '') + ` Гроші, день ${DAYS} | Ідея ціла / покалічена / нічого | Вихідних | Бадьорі / у нормі / сонні |`, '|---|---|---|---|---|---|---|---|---|---|---|', ...rows].join('\n');
}

describe('баланс', () => {
	const res: Record<string, Played[]> = {};
	it('зіграно', { timeout: 120_000 }, async () => {
		for (const [k, way] of Object.entries(WAYS)) {
			res[k] = [];
			for (let i = 0; i < GAMES; i++) res[k].push(await play(way, i));
		}
		if (process.env.BALANCE_OUT) writeFileSync(process.env.BALANCE_OUT, table(res) + '\n');
		expect(Object.values(res).every((ps) => ps.length === GAMES)).toBe(true);
	});

	const rep = (k: string, day: number) => median(res[k].map((p) => then(p, day).rep));
	const passed = (k: string) => res[k].filter((p) => p.investor).length;

	it('відстояти ідею й дбати про команду вигідніше, ніж брати все', () => {
		for (const day of [DEADLINE_DAY, 14]) expect(rep('care', day)).toBeGreaterThan(rep('all', day));
		// Навіть якщо кринжові правки впізнаєш не завжди.
		expect(rep('eye', 14)).toBeGreaterThan(rep('all', 14));
		expect(passed('care')).toBeGreaterThanOrEqual(passed('all'));
	});

	it('дбати вигідніше, ніж заганяти без вихідних', () => {
		expect(rep('care', 14)).toBeGreaterThan(rep('never', 14));
	});

	it('хто бере все, виживає, але лишається дрібною агенцією', () => {
		expect(res.all.filter((p) => p.over === 'bankrupt')).toEqual([]);
		expect(tierOf(rep('all', 14))).toBe(1);
	});

	it('на своїх брифах інвестора не пройти', () => {
		expect(passed('own')).toBe(0);
		expect(res.own.every((p) => p.over)).toBe(true);
	});

	it('без брифів ні грошей, ні репутації: піца, похвала, кава, кіт і вихідні їх не додають', () => {
		for (let i = 0; i < 5; i++) {
			const g = open(i);
			let { money, reputation } = g.state;
			while (!g.state.over) {
				for (let c = 0; c < 20; c++) g.perk('coffee');
				care(g);
				g.rest();
				expect(g.state.money).toBeLessThan(money);
				expect(g.state.reputation).toBe(reputation);
				({ money, reputation } = g.state);
			}
			expect(g.state.day).toBeLessThanOrEqual(DEADLINE_DAY);
		}
	});

	it('двісті кав енергії не змінюють, з кращою кавоваркою — щонайбільше на одиницю', () => {
		const at = (morale: number, stress: number) => {
			const g = open(1);
			for (const r of ROLES) { g.state.morale[r] = morale; g.state.burnout[r] = stress; }
			return g;
		};
		const energy = (g: Game) => energyOf(g.state.morale, g.state.burnout);
		for (const [m, b] of [[70, 10], [95, 0], [30, 90], [20, 100], [100, 40]] as const) {
			const g = at(m, b), was = energy(g);
			for (let i = 0; i < 200; i++) g.perk('coffee');
			expect(energy(g), `${m}/${b}`).toBe(was);
			const h = at(m, b);
			h.state.upgrades = ['coffee'];
			for (let i = 0; i < 200; i++) h.perk('coffee');
			expect(Math.abs(energy(h) - was), `${m}/${b}, кавоварка`).toBeLessThanOrEqual(1);
		}
	});
});
