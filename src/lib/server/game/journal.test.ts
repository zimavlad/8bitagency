import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Burnout, GameState, RunState } from '$lib/types';
import type { CallOptions, ModelClient, ModelResult, RequestParams } from '../model/client';
import { FakeImages } from '../model/images';
import { inboxFor } from './briefs';
import { ledger, resetLedgerCache } from '../ledger';

/** Подію в офісі тест вибирає сам. */
let plan: EventPlan | null = null;
vi.mock('./events', () => ({ planFor: () => plan }));

/** Після кожного запису в журнал тест може сфотографувати теку — рівно те, що лишилось би на диску від убитого сервера. */
let onAppend: ((path: string) => void) | null = null;
vi.mock('./journal', async (original) => {
	const real = await original<typeof import('./journal')>();
	return {
		...real,
		appendJournal: (path: string, e: never) => {
			real.appendJournal(path, e);
			const hook = onAppend;
			if (hook) queueMicrotask(() => hook(path));
		}
	};
});

import type { EventPlan } from './events';
import { Game } from './game';
import { JOURNAL_VERSION, clearJournals, journalPath, pruneJournals, readJournal } from './journal';
import type { Run } from './run';
import { vibeOf } from '$lib/picks';

const MODELS = { agent: 'claude-sonnet-5-5', review: 'claude-haiku-4-5', client: 'claude-sonnet-5-5', gpt: 'claude-haiku-4-5' };
const tmp = mkdtempSync(join(tmpdir(), 'journal-'));
let dirs = 0;
const newDir = () => join(tmp, `d${++dirs}`);
resetLedgerCache(join(tmp, 'ledger'));
// Брифів тут беруть більше, ніж дозволено гравцеві за день.
beforeEach(() => { onAppend = null; plan = null; for (const k of ['PLAYER_BRIEFS_PER_DAY', 'DAILY_USD_CAP']) vi.stubEnv(k, '1000'); });
afterAll(() => { vi.unstubAllEnvs(); rmSync(tmp, { recursive: true, force: true }); });

/**
 * «Платна» модель зі спільною пам'яттю: на той самий запит — та сама відповідь, хай який сервер питає.
 * Відновлений бриф питає те, чого в памʼяті нема, — значить, він розійшовся з тим, що був.
 */
class Oracle implements ModelClient {
	readonly name = 'oracle';
	readonly demo = false;
	requests: string[] = [];
	strange: string[] = [];
	constructor(private book: Map<string, string>, private o: { sealed?: boolean; delay?: (who: string) => number; fail?: (who: string, params: RequestParams) => unknown } = {}) {}
	async call(params: RequestParams, opts: CallOptions): Promise<ModelResult> {
		// Номер брифу щоразу новий, тож у ключ іде лише чий це хід.
		const who = opts.who.split(':').slice(1).join(':');
		this.requests.push(who);
		const wait = this.o.delay?.(who) ?? 0;
		if (wait) await new Promise((r) => setTimeout(r, wait));
		if (opts.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
		const e = this.o.fail?.(who, params);
		if (e) throw e;
		const key = JSON.stringify([who, params]);
		let text = this.book.get(key);
		if (text === undefined) {
			if (this.o.sealed) this.strange.push(`${who}: ${JSON.stringify(params.messages.at(-1)).slice(0, 200)}`);
			text = JSON.stringify(opts.fake());
			this.book.set(key, text);
		}
		return { content: [{ type: 'text', text }], text, stopReason: 'end_turn', model: params.model, usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } };
	}
}

const mk = (dataDir: string, model: ModelClient, images = new FakeImages(), player = 'player-one') => new Game({ dataDir, saveFile: join(dataDir, 'players', `${player}.json`), player, model, images, models: MODELS });
const runOf = (g: Game): Run => g.run(g.state.activeRun!)!;
const beat = () => new Promise((r) => setImmediate(r));
async function until(f: () => boolean, what: () => string = () => '') {
	const t = Date.now();
	while (!f()) {
		if (Date.now() - t > 5000) throw new Error(`не дочекались: ${what()}`);
		await beat();
	}
}
const WAITING = ['pick_position', 'pick_name', 'pick_logo', 'player_core', 'player_content', 'client_decision_core', 'client_decision_content', 'stuck', 'done'];
const waiting = (r: Run) => !r.state.replaying && (WAITING.includes(r.state.phase) || (!!r.state.brief.custom && ['client_core', 'client_content'].includes(r.state.phase)));

/** Гравець, чиє рішення залежить лише від того, що на екрані: до й після перезапуску він грає однаково. */
function move(g: Game, r: Run) {
	const s = r.state;
	const v = s.verdicts.at(-1);
	let no: string | null = null;
	if (s.phase === 'pick_position' || s.phase === 'pick_name') no = r.decide(s.rerolls === 2 ? { action: 'more' } : { action: 'pick', index: 1 });
	else if (s.phase === 'pick_logo') no = r.decide({ action: 'pick', index: 2 });
	else if (s.phase === 'player_core' || s.phase === 'player_content') {
		if (!g.state.perks.pizza) g.perk('pizza');
		no = r.decide(s.phase === 'player_content' && s.editAvailable ? { action: 'edit', notes: ['банер сміливіше', 'ще коротше'] } : { action: 'submit' });
	} else if (s.phase === 'client_core' || s.phase === 'client_content') no = r.decide(s.clientRound === 1 ? { action: 'feedback', notes: ['більше гумору', 'лого більше'] } : { action: 'continue' });
	else if (v?.verdict === 'ok') no = r.decide({ action: 'continue' });
	else {
		if (!g.state.perks.coffees) g.perk('coffee');
		// Першого разу бере замало — буде зайве коло з правками, що повернулись; далі — все.
		no = r.decide({ action: 'retry', picks: v!.round === 1 && s.phase === 'client_decision_core' ? [0] : v!.demands.map((_, i) => i).filter((i) => i !== v!.clash?.[1]) });
		// Генератор купили, поки команда вже працює.
		if (!no && g.state.money > 20000 && !g.state.upgrades) g.buy('generator');
	}
	if (no) throw new Error(`${s.phase}: ${no}`);
}
async function play(g: Game, r: Run, each: (r: Run) => void = () => undefined) {
	for (;;) {
		await until(() => waiting(r), () => r.state.phase);
		each(r);
		if (r.state.phase === 'done') return;
		if (r.state.phase === 'stuck') throw new Error(`став: ${r.state.stuck?.message}`);
		move(g, r);
		await beat();
	}
}

/** Те саме, крім годинника стіни й часу в іменах картинок. */
const plain = (x: unknown) => JSON.parse(JSON.stringify(x).replace(/(instagram|youtube)-[a-z0-9]+\.png/g, '$1.png').replace(/"at":\d+/g, '"at":0')) as unknown;
/** Паралельні кроки після перезапуску можуть закінчитись в іншому порядку: порівнюємо без нього. */
const loose = (s: RunState) => {
	const p = plain(s) as RunState;
	const lines = (x: { who: string; text: string }[]) => x.map((l) => `${l.who}: ${l.text}`).sort();
	// Ті самі доданки в іншому порядку дають інший хвіст після коми.
	return { ...p, costUsd: +p.costUsd.toFixed(9), speech: null, log: lines(p.log), changed: [...p.changed].sort(), steps: p.steps.map((x) => ({ ...x, lines: [...x.lines].sort() })), verdicts: p.verdicts.map((v) => ({ ...v, hit: [...(v.hit ?? [])].sort() })) };
};
const calls = (path: string) => readJournal(path)!.entries.filter((e) => e.k === 'call').length;

interface Snap { dir: string; entries: number; phase: string; state?: RunState }
/** Бриф без перезапусків; після кожного запису й у кожному очікуванні — знімок теки. */
async function original(custom: boolean, delay?: (who: string) => number, reputation = 15) {
	const dir = newDir();
	const book = new Map<string, string>();
	const model = new Oracle(book, { delay });
	const images = new FakeImages();
	const g = mk(dir, model, images);
	if (reputation !== 15) Object.assign(g.state, { reputation, inbox: inboxFor(3, reputation) });
	const before = structuredClone(g.state);
	const kills: Snap[] = [], waits: Snap[] = [];
	let id = '';
	const shot = (state?: RunState): Snap => {
		const to = newDir();
		cpSync(dir, to, { recursive: true });
		return { dir: to, entries: readFileSync(journalPath(dir, 'player-one', id), 'utf8').split('\n').length - 1, phase: runOf(g).state.phase, state };
	};
	onAppend = (path) => { if (path.startsWith(dir) && existsSync(path)) kills.push(shot()); };
	const { run, error } = g.start(custom ? { custom: { business: 'Майстерня велосипедів', goals: 'більше людей навесні', wishes: 'з гумором', competitors: 'усі', usp: 'лагодимо при вас' } } : { briefId: g.state.inbox[0].id });
	expect(error).toBeUndefined();
	id = run!.id;
	await play(g, run!, (r) => { if (r.state.phase !== 'done') waits.push(shot(structuredClone(r.state))); });
	onAppend = null;
	return { book, model, images, before, kills, waits, id, state: run!.state, game: g.state, trace: run!.trace };
}
const gamePlain = (s: GameState) => plain({ ...s, taken: s.taken ?? [], ledger: null });

describe.each([
	['вхідний бриф', false, 15, null],
	['свій бриф', true, 15, null],
	['середній клієнт з порадником, тривога', false, 45, { kind: 'alert', at: 3 }],
	['великий клієнт, вирішують двоє, нема світла', false, 80, { kind: 'blackout', at: 7 }]
] as const)('сервер убили: %s', (_, custom, reputation, event) => {
	it('у кожному очікуванні й після кожної записаної відповіді — далі те саме, і вдруге не платимо', { timeout: 60_000 }, async () => {
		plan = event;
		const ref = await original(custom, undefined, reputation);
		const steps = ref.state.verdicts.filter((v) => v.verdict === 'rework');
		if (reputation === 45) expect(steps.filter((v) => v.adviser).length).toBe(2);
		if (reputation === 80) expect(steps.some((v) => v.clash)).toBe(true);
		if (event) expect(ref.state.log.some((l) => /тривога|Світла нема/u.test(l.text))).toBe(true);
		expect(ref.state.result?.verdict).toBe('ok');
		expect(new Set(ref.waits.map((w) => w.phase))).toEqual(new Set(custom
			? ['pick_position', 'pick_name', 'pick_logo', 'client_core', 'player_core', 'player_content', 'client_content']
			: ['pick_position', 'pick_name', 'pick_logo', 'client_decision_core', 'player_core', 'player_content', 'client_decision_content']));

		// 1. Очікування: той самий стан, жодного запиту й жодного цента.
		for (const w of ref.waits) {
			const model = new Oracle(ref.book, { sealed: true });
			const images = new FakeImages();
			const spent = ledger().claude.spent;
			const g = mk(w.dir, model, images);
			const run = runOf(g);
			expect(run.state.replaying).toBe(true);
			await until(() => !run.state.replaying);
			expect(plain(run.state), w.phase).toEqual(plain(w.state));
			expect(model.requests).toEqual([]);
			expect(images.prompts).toEqual([]);
			expect(ledger().claude.spent).toBe(spent);
			run.drop();
		}

		// 2. Після кожного рядка журналу, зокрема посеред паралельної роботи: дограємо до кінця.
		expect(ref.kills.length).toBeGreaterThan(custom ? 35 : 55);
		const mid = new Set<string>();
		for (const k of ref.kills) {
			const path = journalPath(k.dir, 'player-one', ref.id);
			if (!existsSync(path)) continue;
			const known = calls(path);
			const drawn = readJournal(path)!.entries.filter((e) => e.k === 'image').length;
			const model = new Oracle(ref.book, { sealed: true });
			const images = new FakeImages();
			const spent = ledger().claude.spent;
			const g = mk(k.dir, model, images);
			const run = runOf(g);
			await play(g, run);
			expect(model.strange, `після запису ${k.entries}`).toEqual([]);
			expect(plain(run.state), `після запису ${k.entries}, ${k.phase}`).toEqual(plain(ref.state));
			expect(gamePlain(g.state)).toEqual(gamePlain(ref.game));
			// Разом до і після — рівно стільки запитів, скільки в брифі без перезапуску.
			expect(known + model.requests.length).toBe(ref.model.requests.length);
			expect(drawn + images.prompts.length).toBe(ref.images.prompts.length);
			expect(ledger().claude.spent - spent).toBeCloseTo(ref.state.costUsd - paid(ref, known), 6);
			expect(run.trace.map((t) => [t.who, t.response.replace(/-[a-z0-9]+\.png/, ''), t.usd])).toEqual(ref.trace.map((t) => [t.who, t.response.replace(/-[a-z0-9]+\.png/, ''), t.usd]));
			mid.add(k.phase);
		}
		for (const phase of ['naming', 'content', 'images', 'rework_core', 'rework_content', 'huddle']) expect(mid, phase).toContain(phase);
	});
});
/** Скільки коштували перші n відповідей брифу. */
const paid = (ref: { trace: { purpose: string; usd: number }[] }, n: number) => ref.trace.filter((t) => t.purpose !== 'image').slice(0, n).reduce((s, t) => s + t.usd, 0);

describe('сервер убили посеред паралельної роботи', () => {
	it('відповіді приходять врозкид: записане не питаємо, решту — рівно раз', { timeout: 60_000 }, async () => {
		// Кожному свій темп, щоб порядок відповідей не збігався з порядком запитів.
		let h = 0;
		const delay = (who: string) => (/review|content|copywriter|designer|judge/.test(who) ? [9, 1, 6, 3, 12][(who.length + h++) % 5] : 0);
		const ref = await original(false, delay);
		const parallel = ref.kills.filter((k) => ['huddle', 'naming', 'content', 'images', 'rework_content'].includes(k.phase));
		expect(parallel.length).toBeGreaterThan(12);
		for (const k of parallel) {
			const path = journalPath(k.dir, 'player-one', ref.id);
			const known = calls(path);
			const model = new Oracle(ref.book, { sealed: true, delay });
			const g = mk(k.dir, model);
			const run = runOf(g);
			await play(g, run);
			expect(model.strange, `після запису ${k.entries}`).toEqual([]);
			expect(loose(run.state), `після запису ${k.entries}, ${k.phase}`).toEqual(loose(ref.state));
			expect(known + model.requests.length).toBe(ref.model.requests.length);
		}
	});

	it('кілька перезапусків поспіль, і щоразу з недописаним рядком', async () => {
		const ref = await original(false);
		let dir = ref.kills[3].dir;
		for (const target of [12, 21, 34, 47, 1000]) {
			const path = journalPath(dir, 'player-one', ref.id);
			appendFileSync(path, '{"k":"call","key":"idea#0","te');
			const known = calls(path);
			const model = new Oracle(ref.book, { sealed: true });
			const g = mk(dir, model);
			const run = runOf(g);
			let next = '';
			onAppend = (p) => {
				if (next || !p.startsWith(dir + '/') || !existsSync(p) || readFileSync(p, 'utf8').split('\n').length - 1 < target) return;
				next = newDir();
				cpSync(dir, next, { recursive: true });
			};
			await play(g, run);
			onAppend = null;
			expect(model.strange).toEqual([]);
			expect(plain(run.state)).toEqual(plain(ref.state));
			expect(known + model.requests.length).toBe(ref.model.requests.length);
			if (next) dir = next;
		}
	});
});

it('клієнт бачив команду після піци на паузі: після перезапуску обіцяна кількість правок та сама', async () => {
	const dir = newDir();
	const book = new Map<string, string>();
	const g = mk(dir, new Oracle(book));
	// На межі: без піци — «у нормі», з піцою — «бадьорі».
	for (const r of ['strategist', 'copywriter', 'designer'] as const) Object.assign(g.state, { morale: { ...g.state.morale, [r]: 42 }, burnout: { ...g.state.burnout, [r]: 12 } });
	const { run } = g.start({ briefId: g.state.inbox[0].id });
	await until(() => run!.state.phase === 'pick_logo' || (waiting(run!) && (run!.decide({ action: 'pick', index: 0 }), false)));
	run!.setPaused(true);
	run!.decide({ action: 'pick', index: 0 });
	await until(() => run!.state.phase === 'client_core');
	const vibeNow = () => vibeOf(...(['morale', 'burnout'] as const).map((k) => Object.fromEntries(Object.entries(run!.state.agents).map(([r, a]) => [r, a[k]])) as unknown as Burnout) as [Burnout, Burnout]);
	expect(vibeNow()).toBe('normal');
	expect(g.perk('pizza').error).toBeUndefined();
	expect(vibeNow()).toBe('fresh');
	run!.setPaused(false);
	await until(() => run!.state.phase === 'client_decision_core');
	expect(run!.state.verdicts[0].vibe).toBe('fresh');
	const to = newDir();
	cpSync(dir, to, { recursive: true });
	const model = new Oracle(book, { sealed: true });
	const again = runOf(mk(to, model));
	await until(() => !again.state.replaying);
	expect(plain(again.state)).toEqual(plain(run!.state));
	expect(model.requests).toEqual([]);
	run!.drop();
	again.drop();
});

describe('відновити неможливо', () => {
	const midway = async () => {
		const dir = newDir();
		const book = new Map<string, string>();
		const g = mk(dir, new Oracle(book));
		const before = structuredClone(g.state);
		const brief = g.state.inbox[1];
		const { run } = g.start({ briefId: brief.id });
		await until(() => run!.state.phase === 'pick_name' || (waiting(run!) && (move(g, run!), false)));
		const to = newDir();
		cpSync(dir, to, { recursive: true });
		run!.drop();
		return { dir: to, book, before, brief, path: journalPath(to, 'player-one', run!.id) };
	};
	const same = (g: Game, { before, brief }: { before: GameState; brief: { id: string } }) => {
		expect(g.state).toMatchObject({ day: before.day, money: before.money, reputation: before.reputation, burnout: before.burnout, morale: before.morale, hp: before.hp, activeRun: null, history: [] });
		expect(g.state.inbox[0].id).toBe(brief.id);
		expect(g.state.inbox.map((b) => b.id).sort()).toEqual(before.inbox.map((b) => b.id).sort());
		expect(g.state.taken ?? []).not.toContain(brief.id);
		expect(g.state.activeBrief).toBeUndefined();
	};

	it.each([
		['журналу нема', (p: string) => rmSync(p)],
		['журнал битий посередині', (p: string) => writeFileSync(p, readFileSync(p, 'utf8').replace('"k":"call"', '"k:'))],
		['журнал від іншої версії сценарію', (p: string) => writeFileSync(p, readFileSync(p, 'utf8').replace(`"v":${JOURNAL_VERSION}`, '"v":999'))]
	] as const)('%s: бриф одразу у вхідних, нічого не втрачено', async (_, spoil) => {
		const m = await midway();
		spoil(m.path);
		const model = new Oracle(m.book);
		const g = mk(m.dir, model);
		same(g, m);
		expect(model.requests).toEqual([]);
		expect(existsSync(m.path)).toBe(false);
		// і на диску те саме: ще один перезапуск нічого не псує
		same(mk(m.dir, model), m);
	});

	it.each([
		['рішення не для того етапу', (l: string[]) => l.map((x) => x.replace('"phase":"pick_position"', '"phase":"pick_logo"'))],
		['відповідь, якої сценарій не питав', (l: string[]) => [...l, l.find((x) => x.includes('"read#0"'))!.replace('read#0', 'read#7')]],
		['відповідь пропала', (l: string[]) => l.filter((x) => !x.includes('"positioning#0"'))],
		['відповідь, яку код більше не приймає', (l: string[]) => l.map((x) => (x.includes('"positioning#0"') ? JSON.stringify({ ...JSON.parse(x), text: '{"options":[]}' }) : x))]
	] as const)('%s: те саме', async (_, spoil) => {
		const m = await midway();
		writeFileSync(m.path, spoil(readFileSync(m.path, 'utf8').split('\n').filter(Boolean)).join('\n') + '\n');
		const model = new Oracle(m.book);
		const g = mk(m.dir, model);
		const run = runOf(g);
		await until(() => run.state.phase === 'done');
		expect(run.state.result).toMatchObject({ verdict: 'dropped', technical: true, paid: 0, repDelta: 0 });
		expect(run.state.replaying).toBeUndefined();
		same(g, m);
		expect(model.requests).toEqual([]);
		expect(existsSync(m.path)).toBe(false);
	});

	it('поки бриф відновлюється, рішення не приймаються, а кава не губиться', async () => {
		const m = await midway();
		const g = mk(m.dir, new Oracle(m.book));
		const run = runOf(g);
		expect(run.decide({ action: 'pick', index: 0 })).toMatch(/відновлюється/);
		const morale = run.state.agents.designer.morale;
		expect(g.perk('coffee').error).toBeUndefined();
		run.setPaused(true);
		await until(() => !run.state.replaying);
		expect(run.state.phase).toBe('pick_name');
		expect(run.state.agents.designer.morale).toBe(morale + 1);
		expect(readFileSync(m.path, 'utf8')).toContain('"k":"adjust"');
		run.drop();
	});
});

describe('журнали на диску', () => {
	it('після кінця, «кинути» і нової гри журналу нема; чужі не чіпаємо', async () => {
		const dir = newDir();
		const g = mk(dir, new Oracle(new Map()));
		mkdirSync(join(dir, 'journal', 'player-two'), { recursive: true });
		writeFileSync(join(dir, 'journal', 'player-two', 'r1.jsonl'), '');
		const files = () => readdirSync(join(dir, 'journal', 'player-one'));
		const { run } = g.start({ briefId: g.state.inbox[0].id });
		expect(files()).toEqual([`${run!.id}.jsonl`]);
		await until(() => run!.state.phase === 'pick_position');
		run!.drop();
		await beat();
		expect(files()).toEqual([]);
		g.start({ briefId: g.state.inbox[0].id });
		g.reset();
		await beat();
		expect(files()).toEqual([]);
		expect(readdirSync(join(dir, 'journal', 'player-two'))).toEqual(['r1.jsonl']);
	});

	it('старі прибираються, свіжі лишаються; той самий крок записали двоє — чинна остання відповідь', () => {
		const dir = newDir();
		const line = (o: object) => JSON.stringify(o) + '\n';
		const write = (id: string, body: string) => { const p = journalPath(dir, 'p', id); mkdirSync(join(dir, 'journal', 'p'), { recursive: true }); writeFileSync(p, body); return p; };
		const start = line({ k: 'start', v: JOURNAL_VERSION, id: 'a', at: '', brief: {}, seed: {} });
		const old = write('old', start), fresh = write('fresh', start + line({ k: 'call', key: 'read#0', text: '1' }) + line({ k: 'decide', phase: 'pick_name', d: {} }) + line({ k: 'call', key: 'read#0', text: '2' }));
		utimesSync(old, new Date(0), new Date(0));
		pruneJournals(dir);
		expect([existsSync(old), existsSync(fresh)]).toEqual([false, true]);
		expect(readJournal(fresh)!.entries).toMatchObject([{ key: 'read#0', text: '2' }, { k: 'decide' }]);
		clearJournals(dir, 'p', 'fresh');
		expect(existsSync(fresh)).toBe(true);
		clearJournals(dir, 'p');
		expect(existsSync(fresh)).toBe(false);
	});
});
