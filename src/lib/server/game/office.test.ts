import { cpSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	ALERT_STRESS, BLACKOUT_STEPS, BLACKOUT_STRESS, CAT_MORALE, EVENT_CHANCE, EVENT_FROM_DAY, PLANTS_MORALE, REST, REST_SOFA, ROLES, UPGRADES, UPGRADE_COST,
	type Brief, type Burnout, type ClientVerdict, type OfficeEvent
} from '$lib/types';
import type { CallOptions } from '../model/client';
import { FakeModel } from '../model/fake';
import { FakeImages } from '../model/images';
import { resetLedgerCache } from '../ledger';
import { resetLimits } from '../limits';
import { inboxFor } from './briefs';
import { planFor, type EventPlan } from './events';
import { Game, seedOf } from './game';
import { journalPath } from './journal';
import { Run, type RunDeps } from './run';
import { normAdviser, normClient } from './steps';

const MODELS = { agent: 'a', review: 'r', client: 'c', gpt: 'g' };
const all = (n: number): Burnout => ({ strategist: n, copywriter: n, designer: n });
const tmp = (p: string) => mkdtempSync(join(tmpdir(), `${p}-`));
beforeEach(() => { vi.unstubAllEnvs(); resetLedgerCache(tmp('ledger')); resetLimits(tmp('limits')); });
const FRESH = { morale: all(95), burnout: all(0) }, NORMAL = { morale: all(60), burnout: all(35) }, TIRED = { morale: all(25), burnout: all(70) };
const TIER = [0, 15, 45, 80].map((rep) => inboxFor(1, rep)[0]);

function mk(brief: Brief, o: Partial<RunDeps> = {}, answer: (who: string, o: CallOptions) => unknown = () => undefined, id = 'office') {
	const model = new FakeModel();
	const orig = model.call.bind(model);
	model.call = async (p, c) => {
		const x = answer(c.who.split(':').slice(1).join(':'), c);
		if (x instanceof Error) throw x;
		return orig(p, x === undefined ? c : { ...c, fake: () => x });
	};
	const run = new Run(id, brief, { model, images: new FakeImages(), models: MODELS, dataDir: tmp('office'), ...structuredClone(NORMAL), ...o });
	run.start();
	return { run, model };
}
/** Клацає все, крім рішень про правки клієнта: для них — picks. */
async function until(run: Run, f: () => boolean, picks: (v: ClientVerdict) => number[] | undefined = () => undefined) {
	const t = Date.now();
	while (!f()) {
		if (Date.now() - t > 4000) throw new Error(`завис на ${run.state.phase}`);
		const p = run.state.phase;
		if (p === 'pick_position' || p === 'pick_name' || p === 'pick_logo') run.decide({ action: 'pick', index: 0 });
		else if (p === 'player_core' || p === 'player_content') run.decide({ action: 'submit' });
		else if (p.startsWith('client_decision')) {
			const v = run.state.verdicts.at(-1)!;
			run.decide(v.verdict === 'ok' ? { action: 'continue' } : { action: 'retry', picks: picks(v) });
		}
		await new Promise((r) => setImmediate(r));
	}
}
const asked = (run: Run, n = 1) => until(run, () => run.state.phase.startsWith('client_decision') && run.state.verdicts.length === n);
const done = (run: Run, picks?: (v: ClientVerdict) => number[] | undefined) => until(run, () => run.state.phase === 'done', picks);
const prompts = (m: FakeModel, who: string) => m.requests.filter((r) => r.who.endsWith(`:${who}`)).map((r) => String(r.params.messages.at(-1)!.content));

describe('порадник середнього клієнта', () => {
	it('раз на етап, після вибору гравця: правка в роботі, а число обовʼязкових і настрій — без неї', async () => {
		const { run, model } = mk(TIER[2]);
		await asked(run);
		const n = run.state.verdicts[0].demands.length;
		await done(run);
		const by = run.state.verdicts.filter((v) => v.adviser);
		expect(by.map((v) => v.stage)).toEqual(['core', 'content']);
		const v = by[0], a = v.adviser!;
		expect(a.who).toBe(TIER[2].adviser);
		expect(v.picked).toContain(a.index);
		expect(v.demands).toHaveLength(a.mode === 'add' ? n + 1 : n);
		expect(v.kinds).toHaveLength(v.demands.length);
		expect(v.satisfied).toBe(true);
		expect(run.state.speech.concat().some((s) => s.text === a.line) || run.state.log.some((l) => l.who === 'client' && l.text === a.line)).toBe(true);
		const rework = model.requests.filter((r) => r.purpose === 'rework').map((r) => JSON.stringify(r.params.messages.at(-1))).join('\n');
		expect(rework).toContain(v.demands[a.index].slice(0, 20));
		// Наступного кола клієнт цього вже не вигадує наново.
		expect(prompts(model, 'client')[1]).toContain(v.demands[a.index]);
	});

	it('у дрібного, великого й у своєму брифі його нема', async () => {
		for (const b of [TIER[1], TIER[3], { ...TIER[2], custom: true }]) {
			const { run, model } = mk(b);
			if (b.custom) { await until(run, () => run.state.phase === 'client_core'); run.drop(); }
			else await done(run);
			expect(prompts(model, 'adviser')).toEqual([]);
		}
	});

	it('бадьора команда й з порадником може вберегти ідею: він чіпляється лише до знака', async () => {
		for (let i = 0; i < 12; i++) {
			const { run } = mk(TIER[2], structuredClone(FRESH), undefined, `fresh${i}`);
			const safe = (v: ClientVerdict) => v.demands.flatMap((_, k) => (v.cringe!.includes(k) ? [] : [k])).slice(0, Math.max(v.need!, 1));
			// Лише «повітря» про знак і питання: ідею не чіпає ніхто.
			await done(run, safe);
			expect(run.state.ideaState, `fresh${i}`).toBe('alive');
			for (const x of ['idea', 'name', 'slogan'] as const) expect(run.state.elements[x]!.reworks).toBe(0);
		}
	});

	it('лишили як є — додавати нема до чого', async () => {
		let n = 0;
		const only = { opening: 'Ну.', vibe_line: '', reaction: 'Х', mood: 45, demands: [{ text: 'Приберіть слово «тиша»', say: 'Страшно', kind: 'fear', again: 0 }] };
		const { run, model } = mk(TIER[2], structuredClone(FRESH), (who) => (who === 'client' && n++ === 0 ? only : undefined));
		await asked(run);
		run.decide({ action: 'retry', picks: [] });
		await asked(run, 2);
		expect(prompts(model, 'adviser')).toEqual([]);
		expect(run.state.verdicts[0].adviser).toBeUndefined();
		run.drop();
	});

	it('модель упала, промовчала чи полізла в ідею — порада з набору, бриф не стоїть', async () => {
		for (const bad of [Object.assign(new Error('503'), { status: 503 }), { mode: 'add', index: 0, text: '', line: '' }]) {
			const { run } = mk(TIER[2], {}, (who) => (who === 'adviser' ? bad : undefined));
			await until(run, () => !!run.state.verdicts[0]?.adviser || run.state.phase === 'stuck');
			expect(run.state.phase).not.toBe('stuck');
			expect(run.state.verdicts[0].adviser!.line).toMatch(/ каже: .+\.$/u);
			run.drop();
		}
		const say = (text: string, mode = 'add') => () => normAdviser({ mode, index: 0, text, line: 'Син каже: так' }, ['лого більше'], true);
		expect(say('додайте в ідею слово «преміум»')).toThrow();
		expect(say('зовсім інше', 'change')).toThrow();
		expect(say('знаку корону').call(null)).toMatchObject({ mode: 'add' });
		expect(normAdviser({ mode: 'change', index: 7, text: 'а', line: 'б' }, ['лого більше'], false)).toMatchObject({ mode: 'add', index: 0 });
	});
});

describe('великий клієнт: вирішують двоє', () => {
	it('у демо кожне коло з правками має пару, що суперечить, і по безпечній правці від кожного', async () => {
		let paired = 0, rounds = 0;
		for (let i = 0; i < 15; i++) {
			const { run } = mk(TIER[3], {}, undefined, `pair${i}`);
			await done(run, (v) => {
				rounds++;
				if (!v.clash) return undefined;
				paired++;
				expect(v.by).toHaveLength(v.demands.length);
				expect(v.by![v.clash[0]]).not.toBe(v.by![v.clash[1]]);
				for (const who of [0, 1]) expect(v.demands.some((_, k) => v.by![k] === who && !v.cringe!.includes(k) && !v.clash!.includes(k))).toBe(true);
				expect(v.demands.length).toBeGreaterThanOrEqual(4);
				expect(v.demands.length).toBeLessThanOrEqual(7);
				expect(new Set(v.demands).size).toBe(v.demands.length);
				// Обоє чутні вголос, другий підписаний.
				expect(v.lines.some((l) => l.startsWith(`${TIER[3].second!.name}, на гучному: `))).toBe(true);
				expect(v.lines.at(-1)).toBe(v.vibeLine);
				return undefined;
			});
			expect(run.state.result!.verdict).toBe('ok');
		}
		expect(rounds).toBeGreaterThanOrEqual(45);
		expect(paired).toBe(rounds);
	});

	const four = {
		opening: 'Ну.', vibe_line: '', reaction: 'Х', mood: 45, clash: [2, 3],
		demands: [['тінь знаку', 'air', 'me'], ['слоган коротший', 'fear', 'me'], ['слоган довший', 'fear', 'other'], ['фон темніший', 'air', 'other']].map(([text, kind, who]) => ({ text, say: text, kind, who, again: 0 }))
	};
	const round = async (team: typeof NORMAL) => {
		let n = 0;
		const r = mk(TIER[3], structuredClone(team), (who) => (who === 'client' && n++ === 0 ? four : undefined));
		await asked(r.run);
		return r;
	};

	it('обидві з пари взяти не можна', async () => {
		const { run } = await round(NORMAL);
		expect(run.state.verdicts[0]).toMatchObject({ by: [0, 0, 1, 1], clash: [1, 2], need: 2 });
		expect(run.decide({ action: 'retry', picks: [1, 2] })).toMatch(/суперечать/);
		expect(run.decide({ action: 'retry', picks: [1, 3] })).toBeNull();
		await asked(run, 2);
		expect(run.state.verdicts[0].satisfied).toBe(true);
		run.drop();
	});

	it('одного з двох не почули — зайве коло, і непочуте вертається з його підписом', async () => {
		const { run, model } = await round(NORMAL);
		run.decide({ action: 'retry', picks: [0, 1] });
		await asked(run, 2);
		expect(run.state.verdicts[0].satisfied).toBe(false);
		const next = prompts(model, 'client')[1];
		expect(next).toMatch(/Із тих, що ти повторюєш, (його|її): 1, 2\./u);
		expect(run.state.verdicts[1].demands.slice(0, 2)).toEqual(['слоган довший', 'фон темніший']);
		run.drop();
	});

	it('бадьорі: двох безпечних від обох досить; сонні: усі, крім суперечливої', async () => {
		const a = await round(FRESH);
		expect(a.run.state.verdicts[0]).toMatchObject({ vibe: 'fresh', need: 2, needCringe: false });
		a.run.decide({ action: 'retry', picks: [0, 3] });
		await asked(a.run, 2);
		expect(a.run.state.verdicts[0].satisfied).toBe(true);
		a.run.drop();
		const b = await round(TIRED);
		expect(b.run.state.verdicts[0]).toMatchObject({ vibe: 'tired', need: 3 });
		expect(b.run.state.verdicts[0].vibeLine).toMatch(/три/iu);
		b.run.decide({ action: 'retry' });
		await asked(b.run, 2);
		expect(b.run.state.verdicts[0]).toMatchObject({ satisfied: true, picked: [0, 1, 3] });
		b.run.drop();
	});

	it('пара крива або комусь лишилась тільки страшна — звичайне коло, без «обох»', () => {
		const pair = (p: object) => normClient({ ...four, ...p }, 'core', false, { pair: true });
		expect(pair({})).toMatchObject({ clash: [1, 2] });
		for (const clash of [[1, 2], [2, 2], [2], [], [0, 9], 'х']) expect(pair({ clash }).clash, JSON.stringify(clash)).toBeUndefined();
		expect(pair({ demands: four.demands.map((d, i) => (i === 3 ? { ...d, kind: 'fear' } : d)) }).by).toBeUndefined();
		expect(normClient(four, 'core', false).by).toBeUndefined();
	});

	it('у великих є другий і рекламний бюджет, у двох чек як у середніх; у середніх є порадник', () => {
		const seen = new Map<string, Brief>();
		for (const rep of [45, 80]) for (let d = 1; d < 60; d++) for (const b of inboxFor(d, rep)) seen.set(b.id, b);
		const big = [...seen.values()].filter((b) => b.tier === 3), mid = [...seen.values()].filter((b) => b.tier === 2);
		expect(big.length).toBeGreaterThanOrEqual(6);
		expect(big.every((b) => b.budget && b.second)).toBe(true);
		expect(big.filter((b) => b.fee >= 12000 && b.fee <= 20000).length).toBeGreaterThanOrEqual(2);
		expect(mid.every((b) => b.budget && b.adviser)).toBe(true);
	});
});

describe('тривога й відключення світла', () => {
	const play = async (plan: EventPlan | null, o: Partial<RunDeps> = {}) => {
		const events: string[] = [];
		const run = new Run('event', TIER[1], {
			model: new FakeModel(), images: new FakeImages(), models: MODELS, dataDir: tmp('event'), ...structuredClone(NORMAL), plan, ...o,
			onChange: (r) => { const e = r.state.event; const s = e ? `${e.kind}|${e.generator ?? ''}|${r.state.phase}` : ''; if (s && events.at(-1) !== s) events.push(s); }
		});
		run.start();
		await done(run);
		return { run, events, stress: run.state.result!.burnoutDelta, notes: run.state.log.filter((l) => l.who === 'system').map((l) => l.text) };
	};

	it('тривога: стрес і година, жодного вибору, і бриф іде далі', async () => {
		const quiet = await play(null), alert = await play({ kind: 'alert', at: 4 });
		for (const r of ROLES) expect(alert.stress[r]).toBe(quiet.stress[r] + ALERT_STRESS);
		expect(alert.run.state.clock).toBe(quiet.run.state.clock + 1);
		expect(alert.run.state.result).toMatchObject({ verdict: 'ok', paid: quiet.run.state.result!.paid });
		expect(alert.notes).toEqual(expect.arrayContaining(['Повітряна тривога. Команда в укритті.', 'Відбій. Повертаємось до роботи.']));
		expect(alert.events.every((e) => e.startsWith('alert') && !/pick|decision|player/.test(e))).toBe(true);
		expect(alert.run.state.event).toBeUndefined();
	});

	it('застала одразу після вибору гравця: вікно рішення не відкривається вдруге', async () => {
		let during: { event?: string; asking?: boolean }[] = [];
		const { run } = mk(TIER[1], { plan: { kind: 'alert', at: 3 }, onChange: (r) => { if (r.state.event) during.push({ event: r.state.event.kind, asking: r.state.asking }); } });
		await until(run, () => run.state.phase === 'pick_position' && !!run.state.asking);
		during = [];
		expect(run.decide({ action: 'pick', index: 0 })).toBeNull();
		expect(run.state.asking).toBeUndefined();
		await until(run, () => run.state.phase === 'pick_name' && !!run.state.asking);
		expect(during.length).toBeGreaterThan(0);
		expect(during.every((x) => x.event === 'alert' && !x.asking)).toBe(true);
	});

	it('поки тривога, у стані нема жартів: статус, крок і картки людей кажуть лише про укриття', async () => {
		let seen: string[] = [];
		const run = new Run('event', TIER[1], {
			model: new FakeModel(), images: new FakeImages(), models: MODELS, dataDir: tmp('event'), ...structuredClone(NORMAL), plan: { kind: 'alert', at: 5 }, paceMs: 1,
			onChange: (r) => { const s = r.state; if (s.event) seen = [s.status, s.task?.label ?? s.status, ...ROLES.map((x) => s.agents[x].doing)]; }
		});
		run.start();
		await until(run, () => run.state.phase === 'pick_logo');
		expect(new Set(seen)).toEqual(new Set(['Повітряна тривога. Команда в укритті.', 'в укритті']));
		expect(ROLES.some((r) => run.state.agents[r].doing === 'в укритті')).toBe(false);
		run.drop();
	});

	it('без світла: три кроки по дві години й трохи стресу; з генератором — нічого', async () => {
		const quiet = await play(null), dark = await play({ kind: 'blackout', at: 3 }), lit = await play({ kind: 'blackout', at: 3 }, { generator: true });
		expect(dark.run.state.clock).toBe(quiet.run.state.clock + BLACKOUT_STEPS);
		for (const r of ROLES) expect(dark.stress[r]).toBe(quiet.stress[r] + BLACKOUT_STEPS * BLACKOUT_STRESS);
		expect(dark.notes).toEqual(expect.arrayContaining(['Світла нема. Працюємо повільніше.', 'Світло дали.']));
		expect(lit.run.state.clock).toBe(quiet.run.state.clock);
		expect(lit.stress).toEqual(quiet.stress);
		expect(lit.notes).toContain('Світла нема. Генератор працює.');
		expect(lit.events[0]).toMatch(/^blackout\|true/);
	});

	it('без світла крок триває в півтора раза довше', async () => {
		const paces = new Set<number>();
		const { run } = mk(TIER[1], { plan: { kind: 'blackout', at: 2 }, paceMs: 2, onChange: (r) => { if (r.state.task) paces.add(r.state.task.pace); } });
		await until(run, () => run.state.phase === 'pick_logo');
		expect([...paces].sort()).toEqual([2, 3]);
		run.drop();
	});

	it('рідко, не раніше третього дня, не більш як одна; «Без тривог» вимикає обидві', () => {
		const plans = Array.from({ length: 4000 }, (_, i) => planFor(`r${(1.77e12 + i * 7919).toString(36)}${i % 36}`, EVENT_FROM_DAY));
		const share = (k: OfficeEvent) => plans.filter((p) => p?.kind === k).length / plans.length;
		for (const k of ['alert', 'blackout'] as const) expect(Math.abs(share(k) - EVENT_CHANCE[k])).toBeLessThan(0.03);
		expect(new Set(plans.flatMap((p) => (p ? [p.at] : [])))).toEqual(new Set([2, 3, 4, 5, 6, 7]));
		for (let i = 0; i < 200; i++) {
			expect(planFor(`x${i}`, EVENT_FROM_DAY - 1)).toBeNull();
			expect(planFor(`x${i}`, 9, true)).toBeNull();
		}
	});
});

describe('покращення офісу й кіт', () => {
	const game = (dataDir = tmp('game')) => new Game({ dataDir, player: 'one', model: new FakeModel(), images: new FakeImages(), models: MODELS });
	const team = (g: Game, stress: number, morale: number, hp = 60) => Object.assign(g.state, { burnout: all(stress), morale: all(morale), hp: all(hp), money: 50000 });

	it('кожне міняє рівно своє число', () => {
		const rested = (item?: 'sofa' | 'plants') => { const g = game(); team(g, 60, 50); if (item) expect(g.buy(item).error).toBeUndefined(); g.rest(); return g.state; };
		const base = rested(), sofa = rested('sofa'), plants = rested('plants');
		expect([base.burnout.designer, base.morale.designer, base.hp.designer]).toEqual([60 - REST.stress, 50 + REST.morale, 60 + REST.hp]);
		expect([sofa.burnout.designer, sofa.morale.designer, sofa.hp.designer]).toEqual([60 - REST_SOFA.stress, 50 + REST_SOFA.morale, 60 + REST_SOFA.hp]);
		expect(plants.morale.designer).toBe(base.morale.designer + PLANTS_MORALE);
		expect(plants.burnout).toEqual(base.burnout);
		const g = game();
		team(g, 40, 50);
		g.buy('coffee');
		g.perk('coffee');
		expect([g.state.burnout.designer, g.state.morale.designer]).toEqual([40, 51]);
		g.perk('coffee');
		expect([g.state.burnout.designer, g.state.morale.designer]).toEqual([41, 52]);
	});

	it('гроші списано раз; вдруге, без грошей і невідоме — відмова', () => {
		const g = game();
		team(g, 10, 50);
		for (const u of UPGRADES) {
			const was = g.state.money;
			expect(g.buy(u).error).toBeUndefined();
			expect(g.state.money).toBe(was - UPGRADE_COST[u]);
			expect(g.buy(u).error).toMatch(/вже стоїть/);
			expect(g.state.money).toBe(was - UPGRADE_COST[u]);
		}
		expect(g.buy('jet' as never).error).toBeTruthy();
		const poor = game();
		poor.state.money = 100;
		expect(poor.buy('plants').error).toMatch(/Не вистачає/);
		expect(poor.state).toMatchObject({ money: 100 });
	});

	it('кіт — раз на день усім, і посеред брифу теж', async () => {
		const g = game();
		team(g, 20, 50);
		expect(g.perk('cat').error).toBeUndefined();
		expect(g.state.morale).toEqual(all(50 + CAT_MORALE));
		expect(g.perk('cat').error).toMatch(/Завтра/);
		g.rest();
		const { run } = g.start({ briefId: g.state.inbox[0].id });
		await until(run!, () => run!.state.phase === 'pick_name');
		const was = run!.state.agents.designer.morale;
		expect(g.perk('cat').error).toBeUndefined();
		expect(g.perk('cat').error).toBeTruthy();
		expect(run!.state.agents.designer.morale).toBe(was + CAT_MORALE);
		run!.drop();
	});

	it('генератор купили без світла — вмикається одразу, і після перезапуску теж', async () => {
		const dir = tmp('power');
		const g = game(dir);
		team(g, 10, 60);
		g.state.day = 5;
		// Шукаємо бриф, якому випало відключення до вибору знака.
		const now = vi.spyOn(Date, 'now');
		let t = 1.8e12;
		const plan = () => planFor(`r${t.toString(36)}1${seedOf('one').toString(36)}`, 5);
		while (plan()?.kind !== 'blackout' || plan()!.at !== 3) t++;
		now.mockReturnValue(t);
		const run = g.start({ briefId: g.state.inbox[0].id }).run!;
		now.mockRestore();
		await until(run, () => run.state.phase === 'pick_position');
		expect(run.state.event).toEqual({ kind: 'blackout', generator: false });
		expect(g.buy('generator').error).toBeUndefined();
		expect(run.state.event).toEqual({ kind: 'blackout', generator: true });
		const { clock } = run.state;
		expect(readFileSync(journalPath(dir, 'one', run.id), 'utf8')).toContain('"k":"power"');
		const copy = tmp('power2');
		cpSync(dir, copy, { recursive: true });
		const again = game(copy).run(run.id)!;
		await until(again, () => !again.state.replaying);
		expect(again.state).toMatchObject({ phase: 'pick_position', clock, event: { kind: 'blackout', generator: true } });
		expect(again.state.agents).toEqual(run.state.agents);
		// Наступні кроки вже без зайвих годин.
		run.decide({ action: 'pick', index: 0 });
		await until(run, () => run.state.phase === 'pick_name');
		expect(run.state.clock).toBe(clock + 2);
		run.drop();
		again.drop();
	});
});
