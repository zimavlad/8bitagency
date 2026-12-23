import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Платна гілка без платних запитів: «справжня» модель тут — та сама підставна, лише не каже, що вона демо.
vi.mock('./model/anthropic', async () => {
	const { FakeModel } = await import('./model/fake');
	return {
		AnthropicModel: class extends FakeModel {
			override readonly demo = false as unknown as true;
			constructor() {
				super({ delayMs: [5, 10] });
			}
		}
	};
});

import { access, activeRuns, app, pageData, peek } from './app';
import { noteSpend, noteStart, resetLimits } from './limits';
import { ledger } from './ledger';
import * as gameRoute from '../../routes/api/game/+server';
import * as runsRoute from '../../routes/api/runs/+server';
import * as runRoute from '../../routes/api/runs/[id]/+server';
import * as actRoute from '../../routes/api/runs/[id]/act/+server';
import * as eventsRoute from '../../routes/api/runs/[id]/events/+server';
import * as imageRoute from '../../routes/api/images/[run]/[file]/+server';

const dir = mkdtempSync(join(tmpdir(), 'app-'));
let n = 0;
const pid = () => `player-${process.pid}-${++n}`;

beforeAll(() => {
	for (const [k, v] of Object.entries({ DATA_DIR: dir, PACE_MS: '0', ANTHROPIC_API_KEY: 'not-a-key', GEMINI_API_KEY: '', DAILY_USD_CAP: '', PLAYER_BRIEFS_PER_DAY: '2', MAX_ACTIVE_RUNS: '50' })) vi.stubEnv(k, v);
});
afterAll(() => vi.unstubAllEnvs());

type Handler = (e: never) => Response | Promise<Response>;
async function call(h: Handler, o: { pid: string; owner?: boolean; body?: unknown; raw?: string; params?: Record<string, string>; signal?: AbortSignal }) {
	const post = o.body !== undefined || o.raw !== undefined;
	const request = new Request('http://x/', post ? { method: 'POST', body: o.raw ?? JSON.stringify(o.body) } : { signal: o.signal });
	return h({ request, locals: { pid: o.pid, owner: !!o.owner }, params: o.params ?? {} } as never);
}
const post = async (h: Handler, p: string, body: unknown, owner = false, params = {}) => {
	const r = await call(h, { pid: p, owner, body, params });
	return { status: r.status, j: await r.json() };
};
const start = (p: string, owner = false) => post(runsRoute.POST, p, { briefId: (peek(p)?.state ?? app(p).state).inbox[0].id }, owner);
const drop = (p: string, id: string) => post(actRoute.POST, p, { action: 'drop' }, false, { id });
const saved = (p: string) => existsSync(join(dir, 'players', `${p}.json`));

describe('хто просто відкрив сторінку', () => {
	it('не створює ні гри, ні сейва; після першої дії бачить ті самі брифи', async () => {
		const p = pid();
		const seen = await pageData({ pid: p, owner: false });
		expect((await call(gameRoute.GET, { pid: p })).status).toBe(200);
		expect(peek(p)).toBeNull();
		expect(saved(p)).toBe(false);
		expect(seen.game.inbox.length).toBeGreaterThan(0);
		expect(app(p).state.inbox).toEqual(seen.game.inbox);
	});

	it('сміття замість дії теж нічого не створює', async () => {
		const p = pid();
		for (const raw of ['null', '[]', '7', '"rest"', '{', '', '{"action":null}', '{"action":"perk"}', '{"action":"perk","kind":"__proto__"}', '{"action":{"toString":1}}', '['.repeat(50_000), '{"action":"calm"}'])
			expect((await call(gameRoute.POST, { pid: p, raw })).status, raw.slice(0, 40)).toBe(400);
		expect((await post(actRoute.POST, p, { action: 'drop' }, false, { id: 'r1' })).status).toBe(404);
		expect((await call(runRoute.GET, { pid: p, params: { id: 'r1' } })).status).toBe(404);
		expect(peek(p)).toBeNull();
	});
});

describe('баланс API', () => {
	it('міняє лише власник', async () => {
		const p = pid();
		const before = structuredClone(ledger());
		const no = await post(gameRoute.POST, p, { action: 'balance', provider: 'claude', usd: 77 });
		expect(no).toEqual({ status: 403, j: { error: 'Баланс змінює лише власник.' } });
		expect(ledger()).toEqual(before);
		// null, рядок і порожній масив перетворились би на нуль — рахунок обнулився б мовчки.
		for (const usd of [null, '', [], '5', true, -1, 1e9]) expect((await post(gameRoute.POST, p, { action: 'balance', provider: 'claude', usd }, true)).status).toBe(409);
		expect((await post(gameRoute.POST, p, { action: 'balance', provider: '__proto__', usd: 5 }, true)).status).toBe(400);
		expect(ledger()).toEqual(before);
		const yes = await post(gameRoute.POST, p, { action: 'balance', provider: 'claude', usd: 77 }, true);
		expect(yes.j.game.ledger.claude.usd).toBe(77);
		expect(yes.j.access).toEqual({ owner: true, briefsLeft: null });
	});
});

describe('ліміти на старті брифу', () => {
	it('паралельні старти одного гравця — один бриф', async () => {
		const p = pid();
		const id = app(p).state.inbox[0].id;
		const all = await Promise.all(Array.from({ length: 20 }, () => post(runsRoute.POST, p, { briefId: id })));
		expect(all.filter((r) => r.status === 200)).toHaveLength(1);
		expect(access(p, false).briefsLeft).toBe(1);
		await drop(p, all.find((r) => r.status === 200)!.j.id);
	});

	it('ліміт гравця: 429 з поясненням, гроші, день і вхідні цілі; власник грає далі', async () => {
		const p = pid();
		const g = app(p);
		noteStart(p);
		noteStart(p);
		const before = structuredClone(g.state);
		const r = await start(p);
		expect(r).toEqual({ status: 429, j: { code: 'player_day', error: 'Сьогоднішні брифи скінчились (2 на день). Наступний завтра.' } });
		expect(g.state).toEqual(before);
		const own = await start(p, true);
		expect(own.status).toBe(200);
		await drop(p, own.j.id);
	});

	it('паралельні старти різних гравців не перебирають місць', async () => {
		vi.stubEnv('MAX_ACTIVE_RUNS', '3');
		const ps = Array.from({ length: 10 }, pid);
		const all = await Promise.all(ps.map((p) => start(p)));
		expect(all.filter((r) => r.status === 200)).toHaveLength(3);
		expect(all.filter((r) => r.j.code === 'busy')).toHaveLength(7);
		expect(activeRuns()).toBe(3);
		// Ті, хто пішов посеред брифу, за пів години гру іншим не закривають.
		expect(activeRuns(Date.now() + 31 * 60_000)).toBe(0);
		await Promise.all(all.map((r, i) => (r.status === 200 ? drop(ps[i], r.j.id) : null)));
		expect(activeRuns()).toBe(0);
		vi.stubEnv('MAX_ACTIVE_RUNS', '50');
	});

	it('денну суму сервера не обходять ні нова кука, ні власник', async () => {
		noteSpend(9.5);
		// Кинуті в попередніх тестах брифи теж дали свою оцінку; відмова на старті не додає нічого.
		const usd = () => JSON.parse(readFileSync(join(dir, 'limits.json'), 'utf8')).usd;
		const before = usd();
		expect(before).toBeGreaterThanOrEqual(9.5);
		for (const owner of [false, true]) expect((await start(pid(), owner)).j).toEqual({ code: 'server_cap', error: 'Денний ліміт сервера вичерпано. Нові брифи завтра.' });
		expect(usd()).toBe(before);
		resetLimits(mkdtempSync(join(tmpdir(), 'limits-')));
	});
});

describe('чужий бриф', () => {
	it('ні стану, ні потоку, ні дій, ні картинок', async () => {
		const [a, b] = [pid(), pid()];
		const { j } = await start(a);
		app(b);
		const params = { id: j.id };
		expect((await call(runRoute.GET, { pid: a, params })).status).toBe(200);
		expect((await call(runRoute.GET, { pid: b, params })).status).toBe(404);
		expect((await call(eventsRoute.GET, { pid: b, params })).status).toBe(404);
		expect((await post(actRoute.POST, b, { action: 'drop' }, false, params)).status).toBe(404);
		expect(app(a).run(j.id)?.state.phase).not.toBe('done');
		const { mkdirSync, writeFileSync } = await import('node:fs');
		mkdirSync(join(dir, 'images', j.id), { recursive: true });
		writeFileSync(join(dir, 'images', j.id, 'instagram-abc.png'), 'png');
		const pic = { run: j.id, file: 'instagram-abc.png' };
		expect((await call(imageRoute.GET, { pid: a, params: pic })).status).toBe(200);
		expect((await call(imageRoute.GET, { pid: b, params: pic })).status).toBe(404);
		expect((await call(imageRoute.GET, { pid: a, params: { ...pic, file: '../../ledger.json' } })).status).toBe(404);
		await drop(a, j.id);
	});

	it('дивні дані в діях і брифі — помилка словами, не 500', async () => {
		const p = pid();
		const odd = { toString: 1, valueOf: 1 };
		for (const body of [{ custom: odd }, { custom: { business: odd, goals: [odd] } }, { custom: [] }, { briefId: odd }, { briefId: '__proto__' }, null]) expect((await post(runsRoute.POST, p, body)).status).toBe(409);
		expect(saved(p)).toBe(false);
		const { j } = await start(p);
		const params = { id: j.id };
		await vi.waitFor(() => expect(app(p).run(j.id)?.state.phase).toBe('pick_position'), 4000);
		for (const index of [odd, null, '0', -1, 0.5, 99, NaN]) expect((await post(actRoute.POST, p, { action: 'pick', index }, false, params)).status).toBe(409);
		for (const body of [{ action: 'edit', notes: odd }, { action: 'retry', picks: [odd, 'x'] }, { action: 'retry', picks: odd }, { action: 'again' }]) expect((await post(actRoute.POST, p, body, false, params)).status).toBe(409);
		expect((await post(actRoute.POST, p, null, false, params)).status).toBe(400);
		await drop(p, j.id);
	});
});

describe('потік подій', () => {
	it('покинуті потоки не збираються: живуть лише останні шість, повільний читач не тягне за собою чергу', async () => {
		const p = pid();
		const { j } = await start(p);
		const run = app(p).run(j.id)!;
		const subs = () => (app(p) as unknown as { listeners: Map<string, Set<unknown>> }).listeners.get(j.id)?.size ?? 0;
		const streams = await Promise.all(Array.from({ length: 30 }, () => call(eventsRoute.GET, { pid: p, params: { id: j.id } })));
		expect(subs()).toBe(6);
		// Перший закрито: віддав, що встиг, і скінчився.
		const dead = streams[0].body!.getReader();
		while (!(await dead.read()).done);

		// Поки ніхто не читав, стан змінився багато разів — читач отримає перший знімок і одразу останній.
		await vi.waitFor(() => expect(run.state.phase).toBe('pick_position'), 4000);
		const slow = streams[29].body!.getReader();
		const next = async () => JSON.parse(new TextDecoder().decode((await slow.read()).value).slice(6)).state.phase;
		expect(await next()).toBe('read');
		expect(await next()).toBe('pick_position');

		for (const s of streams.slice(24, 29)) await s.body!.cancel();
		await slow.cancel();
		expect(subs()).toBe(0);
		await drop(p, j.id);
	});

	it('браузер закрив вкладку — підписка зникає', async () => {
		const p = pid();
		const { j } = await start(p);
		const ctl = new AbortController();
		await call(eventsRoute.GET, { pid: p, params: { id: j.id }, signal: ctl.signal });
		const l = (app(p) as unknown as { listeners: Map<string, Set<unknown>> }).listeners.get(j.id)!;
		expect(l.size).toBe(1);
		ctl.abort();
		expect(l.size).toBe(0);
		await drop(p, j.id);
	});
});

it('сейви лежать лише під іменами гравців', () => {
	expect(readdirSync(join(dir, 'players')).every((f) => /^player-\d+-\d+\.json$/.test(f))).toBe(true);
});
