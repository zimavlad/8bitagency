import { APIUserAbortError } from '@anthropic-ai/sdk';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CUSTOM_FEE, HP_LOSS, HP_SICK, REP_BY_IDEA, REP_OWN, REST, ROLES, dailyCost, type Brief, type Burnout, type Role } from '$lib/types';
import { isAbortError, type CallOptions } from '../model/client';
import { FakeModel } from '../model/fake';
import { FakeImages } from '../model/images';
import { ledger, resetLedgerCache } from '../ledger';
import { briefsLeft, noteSpend, resetLimits, spentToday } from '../limits';
import { inboxFor } from './briefs';
import { Game, newGame, seedOf } from './game';
import { concerns } from './idea';
import { Run } from './run';
import { StepError } from './steps';

const MODELS = { agent: 'a', review: 'r', client: 'c', gpt: 'g' };
const all = (n: number): Burnout => ({ strategist: n, copywriter: n, designer: n });
const tmp = (p: string) => mkdtempSync(join(tmpdir(), `${p}-`));
beforeEach(() => { vi.unstubAllEnvs(); resetLedgerCache(tmp('ledger')); resetLimits(tmp('limits')); });

/** fail — чим відповісти замість моделі; undefined — демо. n — котрий це запит від цього «хто». */
function mk(fail: (who: string, n: number, o: CallOptions) => unknown = () => undefined, answer: (who: string, o: CallOptions) => unknown = () => undefined) {
	const model = new FakeModel();
	const seen: Record<string, number> = {};
	const orig = model.call.bind(model);
	model.call = async (p, o) => {
		const who = o.who.split(':').slice(1).join(':');
		seen[who] = (seen[who] ?? 0) + 1;
		const e = fail(who, seen[who], o);
		if (e instanceof Error) { model.requests.push({ params: structuredClone(p), purpose: o.purpose, who: o.who }); throw e; }
		const x = answer(who, o);
		return orig(p, x === undefined ? o : { ...o, fake: () => x });
	};
	return { model, seen };
}
const http = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });
const game = (model: FakeModel, player = 'one') => new Game({ dataDir: tmp('repair'), player, model, images: new FakeImages(), models: MODELS });
const solo = (model: FakeModel, brief: Brief = inboxFor(1, 40)[0], o: { morale?: Burnout; burnout?: Burnout; hp?: Burnout } = {}) => {
	const run = new Run('repair', brief, { model, images: new FakeImages(), models: MODELS, dataDir: tmp('repair'), burnout: all(20), morale: all(70), ...o });
	run.start();
	return run;
};
async function until(run: Run, f: () => boolean) {
	const t = Date.now();
	while (!f()) {
		if (Date.now() - t > 4000) throw new Error(`завис на ${run.state.phase}: ${run.state.stuck?.message ?? ''}`);
		const p = run.state.phase;
		if (p === 'pick_position' || p === 'pick_name' || p === 'pick_logo') run.decide({ action: 'pick', index: 0 });
		else if (p === 'player_core' || p === 'player_content') run.decide({ action: 'submit' });
		else if (p.startsWith('client_decision')) run.decide(run.state.verdicts.at(-1)!.verdict === 'ok' ? { action: 'continue' } : { action: 'retry' });
		await new Promise((r) => setImmediate(r));
	}
}
const at = (run: Run, phase: string) => until(run, () => run.state.phase === phase || run.state.phase === 'stuck');

describe('крок не вдався', () => {
	it('один збій гравець не бачить: друга спроба мовчазна', async () => {
		const { model } = mk((who, n) => (who === 'client' && n === 1 ? http(529) : undefined));
		const run = solo(model);
		await until(run, () => run.state.phase === 'client_decision_core' || run.state.phase === 'stuck');
		expect(run.state.phase).toBe('client_decision_core');
		run.drop();
	});

	it('друга поспіль — бриф стоїть; «ще раз» іде з того ж місця і нічого попереднього не перепитує', async () => {
		let down = true;
		const { model, seen } = mk((who, n) => (who === 'copywriter' && n > 1 && down ? http(503) : undefined));
		const run = solo(model);
		await at(run, 'stuck');
		expect(run.state.stuck).toMatchObject({ phase: 'naming', message: 'Модель перевантажена. Спробуй ще раз за хвилину.', code: 'model' });
		expect(ROLES.map((r) => run.state.agents[r].status)).not.toContain('thinking');
		expect(run.decide({ action: 'submit' })).toBeTruthy();
		// друга невдача поспіль — знов чекаємо, а не падаємо
		const before = { ...seen };
		expect(run.decide({ action: 'again' })).toBeNull();
		expect(run.state.phase).toBe('naming');
		expect(run.state.agents.copywriter.status).not.toBe('idle');
		await at(run, 'stuck');
		down = false;
		run.decide({ action: 'again' });
		await until(run, () => run.state.phase === 'pick_name');
		expect(run.state.stuck).toBeUndefined();
		// Що було готове до збою, вдруге не питали; рецензії й порада йдуть уперше.
		for (const who of Object.keys(before)) if (who !== 'copywriter') expect(seen[who], who).toBe(before[who]);
		expect(run.decide({ action: 'again' })).toMatch(/нема чого/);
		await until(run, () => run.state.phase === 'done');
		expect(run.state.result!.verdict).toBe('ok');
	});

	it.each([[http(429), 'Модель перевантажена. Спробуй ще раз за хвилину.'], [http(401), 'Сервер не прийняв ключ моделі.'], [new Error('fetch failed'), 'Нема звʼязку з моделлю.'], [new StepError('крива'), 'Відповідь прийшла зіпсована.']])('%s → «%s»', async (e, message) => {
		const run = solo(mk(() => e).model);
		await at(run, 'stuck');
		expect(run.state.stuck!.message).toBe(message);
		run.drop();
	});

	it('крива відповідь — теж збій: перепитуємо, а в розмову вона не потрапляє', async () => {
		const { model } = mk(undefined, (who) => (who === 'copywriter' && model.requests.filter((r) => r.who.endsWith(':copywriter')).length === 1 ? { thought: 'х', variants: [], ideas: [{ idea: 'одна', how: 'х', why: 'х' }] } : undefined));
		const run = solo(model);
		await until(run, () => run.state.phase === 'pick_name');
		const asks = model.requests.filter((r) => r.who.endsWith(':copywriter') && r.purpose === 'core').map((r) => JSON.stringify(r.params.messages));
		expect(asks[1]).toContain('Ідей менше трьох');
		expect(asks[2]).not.toContain('Ідей менше трьох');
		run.drop();
	});

	it('упали кілька паралельних: одне вікно, одна кнопка, готове не переробляємо', async () => {
		let down = true;
		const { model, seen } = mk((who, _, o) => (down && o.purpose === 'content' && who === 'copywriter' ? http(500) : undefined));
		const run = solo(model);
		await at(run, 'stuck');
		await new Promise((r) => setTimeout(r, 5));
		expect(run.state.stuck!.phase).toBe('content');
		const designer = seen.designer;
		down = false;
		run.decide({ action: 'again' });
		await until(run, () => run.state.phase === 'player_content');
		expect(seen.designer).toBe(designer);
		expect(run.state.elements).toMatchObject({ threads: {}, reels: {}, youtube: {}, instagram: {} });
		run.drop();
	});

	it('картинка, суддя й рецензія бриф не тримають', async () => {
		const { model } = mk((who) => (who === 'judge' || who.startsWith('review:') ? http(500) : undefined));
		const images = new FakeImages();
		images.generate = async () => { throw Object.assign(new Error('нема'), { usd: 0.02 }); };
		const run = new Run('soft', inboxFor(1, 40)[0], { model, images, models: MODELS, dataDir: tmp('soft'), burnout: all(20), morale: all(70) });
		run.start();
		await until(run, () => run.state.phase === 'done' || run.state.phase === 'stuck');
		expect(run.state.result).toMatchObject({ verdict: 'ok' });
		expect(run.state.imagesUsd).toBeGreaterThan(0);
	});
});

describe('кинути після збою — без втрат', () => {
	it('день, гроші, вхідні, репутація й люди як були; спроба за день вертається', async () => {
		const { model } = mk((who, _, o) => (o.purpose === 'content' ? http(500) : undefined));
		Object.defineProperty(model, 'demo', { value: false });
		const g = game(model);
		const before = structuredClone(g.state);
		const left = briefsLeft('one', false, false);
		const { run } = g.start({ briefId: g.state.inbox[0].id });
		expect(g.state.money).toBe(before.money + before.inbox[0].prepay);
		expect(briefsLeft('one', false, false)).toBe(left! - 1);
		await at(run!, 'stuck');
		run!.drop();
		expect(run!.state).toMatchObject({ phase: 'done', status: 'Бриф повернувся у вхідні', result: { technical: true, verdict: 'dropped', paid: 0, pay: [], repDelta: 0, burnoutDelta: all(0), moraleDelta: all(0) } });
		expect({ ...g.state, taken: [] }).toEqual({ ...before, taken: [] });
		expect(g.state.taken).toEqual([]);
		expect(briefsLeft('one', false, false)).toBe(left);
		expect(g.start({ briefId: before.inbox[0].id }).run).toBeTruthy();
	});

	it('піца, за яку заплачено, лишається з командою', async () => {
		const g = game(mk((who) => (who === 'client' ? http(500) : undefined)).model);
		const { morale, money } = structuredClone(g.state);
		const { run } = g.start({ briefId: g.state.inbox[0].id });
		await at(run!, 'stuck');
		g.perk('pizza');
		run!.drop();
		expect(g.state.money).toBe(money - 400);
		for (const r of ROLES) expect(g.state.morale[r]).toBe(morale[r] + 8);
	});

	it('свій бриф теж вертається у вхідні, переживає перезапуск, і його можна взяти знову', async () => {
		let down = true;
		const { model } = mk((who) => (down && who === 'designer' ? http(500) : undefined));
		const dataDir = tmp('own');
		const open = () => new Game({ dataDir, player: 'one', model, images: new FakeImages(), models: MODELS });
		const g = open();
		const { run } = g.start({ custom: { business: 'Майстерня велосипедів', goals: 'більше людей навесні', wishes: '', competitors: '', usp: '' } });
		await at(run!, 'stuck');
		run!.drop();
		expect(g.state.inbox).toHaveLength(4);
		const back = open().state.inbox[0];
		expect(back).toMatchObject({ custom: true, client: { name: 'Замовник' } });
		down = false;
		const again = g.start({ briefId: back.id }).run!;
		await until(again, () => again.state.phase === 'client_core');
		expect(again.state.brief.client.name).toBe('Ти');
		again.drop();
	});

	it('кинув, поки повторна спроба ще в дорозі, — теж не його провина; крок вдався — уже його', async () => {
		let mode: 'down' | 'slow' | 'ok' = 'down';
		const { model } = mk((who) => (who === 'copywriter' && mode === 'down' ? http(503) : undefined));
		const orig = model.call.bind(model);
		let free = () => undefined as void;
		model.call = async (p, o) => {
			if (mode === 'slow' && o.who.endsWith(':copywriter')) await new Promise<void>((r) => (free = r));
			return orig(p, o);
		};
		const stuck = async () => {
			mode = 'down';
			const g = game(model);
			const before = structuredClone(g.state);
			const run = g.start({ briefId: g.state.inbox[0].id }).run!;
			await at(run, 'stuck');
			mode = 'slow';
			run.decide({ action: 'again' });
			await new Promise((r) => setTimeout(r, 5));
			expect(run.state.phase).not.toBe('stuck');
			return { g, before, run };
		};
		const a = await stuck();
		a.run.drop();
		free();
		expect(a.run.state.result).toMatchObject({ technical: true, repDelta: 0 });
		expect(a.g.state).toMatchObject({ day: a.before.day, money: a.before.money, reputation: a.before.reputation });
		const b = await stuck();
		mode = 'ok';
		free();
		await at(b.run, 'pick_position');
		b.run.drop();
		expect(b.run.state.result!.technical).toBeUndefined();
		expect(b.g.state.day).toBe(b.before.day + 1);
	});

	it('сервер перезапустився, поки бриф стояв: повтор іде сам, а кинути досі можна без втрат', async () => {
		const { model } = mk((who) => (who === 'copywriter' ? http(503) : undefined));
		const dataDir = tmp('halt');
		const open = (m: FakeModel) => new Game({ dataDir, player: 'one', model: m, images: new FakeImages(), models: MODELS });
		const g = open(model);
		const money = g.state.money;
		await at(g.start({ briefId: g.state.inbox[0].id }).run!, 'stuck');
		// Новий сервер, той самий диск; модель ще думає.
		const slow = new FakeModel({ delayMs: [5000, 5000] });
		const again = open(slow);
		const run = again.run(again.state.activeRun!)!;
		await until(run, () => !run.state.replaying);
		expect(run.state.phase).not.toBe('stuck');
		run.drop();
		expect(run.state.result).toMatchObject({ technical: true });
		expect(again.state).toMatchObject({ day: 1, money });
	});

	it('SDK обриває запит помилкою з іменем Error: кинутий бриф не стає «на збої»', async () => {
		class APIUserAbort extends APIUserAbortError {}
		expect(new APIUserAbort().name).toBe('Error');
		expect(isAbortError(new APIUserAbort())).toBe(true);
		for (const make of [() => new APIUserAbort(), () => new Error('Request was aborted.')]) {
			const model = new FakeModel();
			let cut = () => undefined as void;
			model.call = (_, o) => new Promise((_, no) => { cut = () => no(make()); o.signal?.addEventListener('abort', cut); });
			const g = game(model);
			const run = g.start({ briefId: g.state.inbox[0].id }).run!;
			await new Promise((r) => setTimeout(r, 5));
			run.drop();
			await new Promise((r) => setTimeout(r, 10));
			expect(run.state.phase).toBe('done');
			expect(run.state.stuck).toBeUndefined();
			expect(run.state.result!.technical).toBeUndefined();
		}
	});

	it('передплату вже витратили: у борг не заганяємо, але й задарма її не лишаємо', async () => {
		let down = true;
		const g = game(mk((who) => (down && who === 'client' ? http(500) : undefined)).model);
		const brief = structuredClone(g.state.inbox[0]);
		const { run } = g.start({ briefId: brief.id });
		await at(run!, 'stuck');
		g.state.money = 100;
		run!.drop();
		expect(g.state.money).toBe(0);
		expect(g.state.over).toBeNull();
		const back = g.state.inbox[0];
		const owed = brief.prepay - 100;
		expect(back).toMatchObject({ id: brief.id, prepay: 100, fee: brief.fee - owed });
		// Разом за бриф однаково вийде рівно чек: решта та сама, передплата — без уже витраченого.
		expect(back.fee - back.prepay).toBe(brief.fee - brief.prepay);
		down = false;
		g.start({ briefId: brief.id });
		expect(g.state.money).toBe(100);
	});

	it('кинув сам, коли нічого не ламалось, — як і раніше, день і репутація', async () => {
		const g = game(new FakeModel());
		const { run } = g.start({ briefId: g.state.inbox[0].id });
		await at(run!, 'pick_position');
		run!.drop();
		expect(g.state).toMatchObject({ day: 2, reputation: 12 });
		expect(g.state.history).toHaveLength(1);
	});
});

describe('денний ліміт сервера', () => {
	it('вичерпався посеред брифу: бриф чекає, запити не йдуть; завтра — далі з того ж місця', async () => {
		const { model } = mk();
		Object.defineProperty(model, 'demo', { value: false });
		const g = game(model);
		const { run } = g.start({ briefId: g.state.inbox[0].id });
		await at(run!, 'pick_position');
		noteSpend(10);
		const n = model.requests.length;
		run!.decide({ action: 'pick', index: 0 });
		await at(run!, 'stuck');
		expect(run!.state.stuck).toMatchObject({ code: 'limit', message: 'Денний ліміт сервера вичерпано. Бриф почекає до завтра.' });
		expect(model.requests.length).toBe(n);
		run!.decide({ action: 'again' });
		await new Promise((r) => setTimeout(r, 5));
		expect(run!.state.phase).toBe('stuck');
		expect(model.requests.length).toBe(n);
		vi.stubEnv('DAILY_USD_CAP', '100');
		run!.decide({ action: 'again' });
		await until(run!, () => run!.state.phase === 'pick_name');
		run!.drop();
		// Новий бриф за вичерпаного ліміту не береться, і нічого не списується.
		vi.stubEnv('DAILY_USD_CAP', '');
		const before = structuredClone(g.state);
		expect(g.start({ briefId: g.state.inbox[0].id })).toMatchObject({ code: 'server_cap' });
		expect(g.state).toEqual(before);
	});

	it('у демо ліміту нема', async () => {
		vi.stubEnv('DAILY_USD_CAP', '0');
		const g = game(new FakeModel());
		const { run } = g.start({ briefId: g.state.inbox[0].id });
		await at(run!, 'pick_position');
		expect(run!.state.phase).toBe('pick_position');
		run!.drop();
	});
});

describe('обірваний запит теж коштує', () => {
	it('«почав — кинув» зі запитом у дорозі: оцінка йде в денну межу, а видимий рахунок не чіпаємо', async () => {
		const model = new FakeModel({ delayMs: [5000, 5000] });
		Object.defineProperty(model, 'demo', { value: false });
		// Дрібні запити перед розбором брифу минають одразу: рахуємо тих, хто кинув на творчому.
		const slow = model.call.bind(model), quick = new FakeModel();
		model.call = (p, o) => (o.purpose === 'read' ? slow(p, o) : quick.call(p, o));
		const dataDir = tmp('unseen');
		const seen = ledger(dataDir).claude.spent;
		let n = 0;
		for (; n < 200; n++) {
			const sent = model.requests.length;
			const g = new Game({ dataDir, saveFile: join(dataDir, `${n}.json`), player: `p-${n}`, model, images: new FakeImages(), models: MODELS });
			const { run, code } = g.start({ briefId: g.state.inbox[0].id });
			if (!run) { expect(code).toBe('server_cap'); break; }
			await until(run, () => model.requests.length > sent);
			run.drop();
			await new Promise((r) => setTimeout(r, 1));
		}
		// Без оцінки, з самою підлогою за старт, їх було б девʼяносто.
		expect(n).toBeGreaterThan(5);
		expect(n).toBeLessThan(40);
		expect(ledger(dataDir).claude.spent).toBe(seen);
	});

	it('у демо нічого не рахуємо', async () => {
		const g = game(new FakeModel({ delayMs: [5000, 5000] }));
		const { run } = g.start({ briefId: g.state.inbox[0].id });
		await new Promise((r) => setTimeout(r, 1));
		run!.drop();
		await new Promise((r) => setTimeout(r, 1));
		expect(spentToday()).toBe(0);
	});
});

describe('диск підвів', () => {
	/** Файл там, де має бути тека: будь-який запис усередину падає, хто б не запускав тест. */
	const wall = () => { const f = join(tmp('wall'), 'file'); writeFileSync(f, ''); return join(f, 'dir'); };

	it('рахунок і сейв не записались — бриф іде, а денна межа однаково рахує', async () => {
		const model = new FakeModel();
		Object.defineProperty(model, 'demo', { value: false });
		const orig = model.call.bind(model);
		model.call = async (p, o) => ({ ...(await orig(p, o)), model: p.model, usage: { input_tokens: 1000, output_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } });
		const dataDir = wall();
		resetLedgerCache(dataDir);
		const g = new Game({ dataDir, player: 'one', model, images: new FakeImages(), models: MODELS });
		const { run, error } = g.start({ briefId: g.state.inbox[0].id });
		expect(error).toBeUndefined();
		await at(run!, 'pick_position');
		expect(run!.state.stuck).toBeUndefined();
		expect(spentToday()).toBeGreaterThan(0);
		run!.drop();
		expect(g.state.activeRun).toBeNull();
		expect(g.start({ briefId: g.state.inbox[0].id }).run).toBeTruthy();
	});
});

describe('перший деплой із журналами', () => {
	const old = (player: string, custom = false) => {
		const dataDir = tmp('legacy');
		const s = newGame(3);
		const brief = { ...s.inbox[0], ...(custom ? { custom: true, client: { ...s.inbox[0].client, name: 'Ти' } } : {}) };
		Object.assign(s, { activeRun: 'rold1', money: s.money + brief.prepay, inbox: s.inbox.slice(1), taken: [brief.id] });
		mkdirSync(join(dataDir, 'runs'));
		writeFileSync(join(dataDir, 'save.json'), JSON.stringify(s));
		writeFileSync(join(dataDir, 'runs', 'rold1.json'), JSON.stringify({ player, state: { brief, phase: 'naming', result: null } }));
		return { g: new Game({ dataDir, player: 'one', model: new FakeModel(), images: new FakeImages(), models: MODELS }), brief, money: s.money };
	};
	it('бриф, що йшов на старому сервері, вертається у вхідні з архіву', () => {
		const { g, brief, money } = old('one');
		expect(g.state).toMatchObject({ activeRun: null, money: money - brief.prepay, taken: [] });
		expect(g.state.inbox[0]).toEqual(brief);
		expect(old('one', true).g.state.inbox[0].client.name).toBe('Замовник');
	});
	it('архів чужий — не чіпаємо нічого, крім слота', () => {
		const { g, brief, money } = old('someone');
		expect(g.state).toMatchObject({ activeRun: null, money });
		expect(g.state.inbox.map((b) => b.id)).not.toContain(brief.id);
	});
});

describe('пауза', () => {
	it('посеред паралельних кроків не вішає жодного з них', async () => {
		const model = new FakeModel({ delayMs: [1, 3] });
		const run = solo(model);
		await until(run, () => run.state.phase === 'client_decision_content' || (run.state.phase === 'player_content' && run.state.editAvailable));
		run.setPaused(true);
		run.decide({ action: 'edit', notes: ['сміливіше'] });
		await new Promise((r) => setTimeout(r, 30));
		const n = model.requests.length;
		await new Promise((r) => setTimeout(r, 30));
		expect(model.requests.length).toBe(n);
		run.setPaused(false);
		await until(run, () => run.state.phase === 'player_content');
		expect(model.requests.length).toBe(n + 4);
		run.drop();
	});

	it('кинути на паузі й на збої можна завжди', async () => {
		const run = solo(mk(() => http(500)).model);
		await at(run, 'stuck');
		run.setPaused(true);
		run.drop();
		expect(run.state).toMatchObject({ phase: 'done', paused: false });
		expect(run.state.stuck).toBeUndefined();
	});
});

describe('кого стосується правка', () => {
	const who = (...n: [string, string][]) => [...concerns(n.map(([kind, text]) => ({ kind, text })))].sort();
	it.each([
		['air', 'Додайте знаку тінь, щоб обʼємно', ['designer']],
		['air', 'Шрифт у назві зробіть нормальний', ['designer']],
		['air', 'Щоб більше дихало', ['designer']],
		['air', 'Щось не те', ['designer']],
		['air', 'Крапку в кінці слогана прибрати', ['copywriter']],
		['question', 'Поясніть, кому ми все це кажемо', ['copywriter', 'strategist']],
		['fear', 'Слоган замініть на «Найкращі з 1998 року»', ['copywriter']],
		['fear', 'На «Дошка сорому» додайте золоту рамку й моє фото', ['copywriter']],
		['fear', 'Поставте на знак герб міста', ['designer']],
		['fear', 'Раніше такого не було, давайте як у всіх', ['copywriter']],
		['fear', 'Зробіть, як у конкурента', ['copywriter', 'strategist']],
		// Колір і «знак якості» — ще не логотип: страх про них однаково читає копірайтер.
		['fear', 'Приберіть із дошки червоний, люди злякаються', ['copywriter', 'designer']],
		['fear', 'Поставте на дошку знак якості', ['copywriter']],
		['fear', 'Замініть знаки оклику на крапки', ['copywriter']],
		['', 'Щось не те', ['copywriter', 'designer', 'strategist']],
		// Без типу — правка керівника у своєму брифі.
		['', 'більше гумору', ['copywriter', 'designer', 'strategist']],
		['', 'зробіть лого синім', ['designer']],
		['', 'Прибери з переваги все про посуд', ['strategist']]
	])('%s «%s»', (kind, text, want) => expect(who([kind, text])).toEqual(want));
	it('кілька правок — усі, кого вони стосуються', () => {
		expect(who(['air', 'Лого більше'], ['fear', 'Допишіть до ідеї слово «преміум»'])).toEqual(['copywriter', 'designer']);
		expect(who()).toEqual([]);
	});

	const round = async (text: string, kind: string, rename?: string) => {
		const seen: Record<string, string> = {};
		const { model } = mk(undefined, (who, o) => {
			if (who === 'client') return { opening: 'Ну.', vibe_line: '', reaction: 'Х', mood: 45, demands: [{ text, say: 'Так', kind, again: 0 }] };
			if (rename && o.purpose === 'rework' && who === 'copywriter') return { thought: 'х', changed: true, idea: '', how: '', name: rename, slogan: 'Той самий', why: '' };
			return undefined;
		});
		// Дрібний бізнес: порадника, який додав би ще щось від себе, тут нема.
		const run = solo(model, inboxFor(1, 15)[0], { morale: all(50), burnout: all(40) });
		await until(run, () => run.state.phase === 'client_decision_core');
		const before = structuredClone(run.state.elements);
		run.decide({ action: 'retry', picks: [0] });
		await new Promise<void>((done) => { const i = setInterval(() => { for (const r of ROLES) seen[r] ??= run.state.agents[r].doing; if (run.state.phase === 'player_core') { clearInterval(i); done(); } }, 0); });
		const asked = model.requests.filter((r) => r.purpose === 'rework').map((r) => r.who.split(':')[1] as Role);
		const { state } = run;
		run.drop();
		return { asked, state, before };
	};
	it('тінь на знаку: працює лише дизайнер, решта лишилась як була', async () => {
		const { asked, state, before } = await round('Додайте знаку тінь, щоб обʼємно', 'air');
		expect(asked).toEqual(['designer']);
		expect(state.changed).toEqual(['logo']);
		expect(state.elements.idea).toEqual(before.idea);
		expect(state.stamp).toMatchObject({ full: false });
	});
	it('слоган: знак не чіпаємо й переробленим не називаємо', async () => {
		const { asked, state, before } = await round('Слоган замініть на «Найкращі з 1998 року»', 'fear');
		expect(asked).toEqual(['copywriter']);
		expect(state.changed).toEqual(['slogan']);
		expect(state.elements.logo).toEqual(before.logo);
	});
	it('назва змінилась — знак перегляне й дизайнер', async () => {
		expect((await round('Назву замініть, незрозуміла', 'fear', 'Тепло')).asked).toEqual(['copywriter', 'designer']);
	});
});

describe('здоровʼя', () => {
	it('у брифі — справжнє, а не сто', async () => {
		const g = game(new FakeModel());
		g.state.hp = { strategist: 80, copywriter: 41, designer: 63 };
		const { run } = g.start({ briefId: g.state.inbox[0].id });
		expect(ROLES.map((r) => run!.state.agents[r].hp)).toEqual([80, 41, 63]);
		run!.drop();
	});

	it('стрес від половини — мінус одиниця здоровʼя за день; межа вигорання бʼє значно дужче', () => {
		expect(HP_LOSS.mid).toBe(1);
		expect(HP_LOSS.high).toBeGreaterThan(HP_LOSS.mid);
	});

	it('стрес забирає щоранку; дійшло до краю — лікарняний, і без вихідного бриф не взяти', async () => {
		const g = game(new FakeModel());
		Object.assign(g.state, { burnout: { strategist: 95, copywriter: 55, designer: 10 }, hp: { strategist: HP_SICK + HP_LOSS.high, copywriter: 60, designer: 60 } });
		const { run } = g.start({ briefId: g.state.inbox[0].id });
		run!.drop();
		expect(g.state.hp).toEqual({ strategist: HP_SICK, copywriter: 60 - HP_LOSS.mid, designer: 60 });
		expect(g.state.sick).toEqual(['strategist']);
		const money = g.state.money;
		expect(g.start({ briefId: g.state.inbox[0].id })).toEqual({ error: 'Стратегиня на лікарняному. Дай команді вихідний.' });
		expect(g.state.money).toBe(money);
		g.state.sick = ['strategist', 'designer'];
		expect(g.start({ briefId: g.state.inbox[0].id }).error).toBe('Стратегиня і дизайнер на лікарняному. Дай команді вихідний.');
		g.rest();
		expect(g.state.sick).toEqual([]);
		expect(g.state.hp.strategist).toBe(HP_SICK + REST.hp - HP_LOSS.mid);
		const next = g.start({ briefId: g.state.inbox[0].id });
		expect(next.error).toBeUndefined();
		next.run!.drop();
	});
});

describe('старт і свій бриф', () => {
	it('перші три брифи в різних гравців різні, в одного — ті самі', () => {
		const first = (p: string) => newGame(seedOf(p)).inbox.map((b) => b.id).join();
		const sets = new Set(Array.from({ length: 30 }, (_, i) => first(`player-${i}`)));
		expect(sets.size).toBeGreaterThan(20);
		expect(first('player-1')).toBe(first('player-1'));
		// «Нова гра» — теж інші брифи
		const g = game(new FakeModel());
		const again = new Set(Array.from({ length: 8 }, () => (g.reset(), g.state.inbox.map((b) => b.id).join())));
		expect(again.size).toBeGreaterThan(4);
		for (const b of newGame(5).inbox) expect(b.tier).toBe(1);
	});

	it('свій бриф не вигідніший за вхідні жодного рівня і сам собою інвестора не закриває', () => {
		for (const [tier, rep] of [[1, 15], [2, 50], [3, 80]] as const) {
			const fees = Array.from({ length: 60 }, (_, d) => inboxFor(d + 1, rep, [], d)).flat().filter((b) => b.tier === tier).map((b) => b.fee);
			expect(CUSTOM_FEE[tier]).toBeLessThanOrEqual(Math.min(...fees));
		}
		expect(CUSTOM_FEE[1]).toBeLessThanOrEqual(dailyCost(15, newGame().team));
		expect(REP_OWN).toBeLessThan(REP_BY_IDEA.crippled);
	});
});
