import { beforeAll, describe, expect, it } from 'vitest';
import { ROLES, UPGRADES, type UpgradeId } from '$lib/types';

const ctxProxy = (): any => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ctxProxy()), set: () => true });
const fakeCanvas = () => ({ width: 0, height: 0, getContext: () => ctxProxy() });
let frame: ((t: number) => void) | null = null;
beforeAll(() => {
	(globalThis as any).document = { createElement: () => fakeCanvas(), addEventListener() {}, removeEventListener() {}, hidden: false };
	(globalThis as any).window = { devicePixelRatio: 1 };
	(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} };
	(globalThis as any).requestAnimationFrame = (f: (t: number) => void) => { frame = f; return 1; };
	(globalThis as any).cancelAnimationFrame = () => {};
});
const agent = (o = {}) => ({ spot: 'desk', status: 'idle', burnout: 20, morale: 60, ...o });
const input = (o = {}): any => ({
	agents: { strategist: agent(), copywriter: agent(), designer: agent() }, clientInOffice: false, gptFor: null, speaking: [],
	board: { positioning: false, name: false, slogan: false, logo: false }, logo: null, hour: 12, sky: 'clear', reducedMotion: false,
	client: { gender: 'm', look: 'leather' }, away: false, ...o
});
async function mk(o = {}, w = 982, h = 806, dpr = 1) {
	(globalThis as any).window.devicePixelRatio = dpr;
	const { Office } = await import('./office');
	const office: any = new Office(fakeCanvas() as any, { clientWidth: w, clientHeight: h } as any, input(o));
	// рахуємо рух, а не пікселі
	office.draw = () => {};
	let now = 1;
	/** Прокрутити гру на sec секунд кадрами по 50 мс; each — після кожного кадру. */
	const run = (sec: number, each?: () => void) => { for (let i = 0; i < sec * 20; i++) { frame!((now += 50)); each?.(); } };
	return { office, run };
}
const who = (o: any) => o.people().map((p: any) => p.who).sort();

describe('кадр', () => {
	it('кімната заповнює раму, коли за край іде лише карниз; пікселі лишаються цілими', async () => {
		const S = async (w: number, h: number, d = 1) => (await mk({}, w, h, d)).office.S;
		expect(await S(982, 806)).toBe(3); // 1440×900: було 2
		expect(await S(1462, 986)).toBe(4); // 1920×1080: було 3
		expect(await S(822, 632)).toBe(2); // 1280×720: 3 вже не влізе
		for (const [w, h, d] of [[982, 806, 1], [1462, 986, 1], [982, 806, 2], [900, 640, 1.5], [1100, 650, 1.25]] as const) {
			const { office: o } = await mk({}, w, h, d);
			expect(Math.abs(o.S * d - Math.round(o.S * d))).toBeLessThan(1e-6);
			expect(336 * o.S).toBeLessThanOrEqual(w * 1.08);
			expect(248 * o.S).toBeLessThanOrEqual(h * 1.08);
			// підлога — низ арту 259 — завжди в кадрі
			expect(o.TY + 259 * o.S).toBeLessThanOrEqual(h + 1);
			expect(o.movable).toBe(false);
		}
	});
});

describe('меблі', () => {
	const sets: UpgradeId[][] = [[], ['sofa'], ['plants'], [...UPGRADES]];
	it('з будь-якими покупками шлях між усіма місцями обходить меблі', async () => {
		const { findPath, inFurniture, catSpots } = await import('./office');
		const spots = [{ gx: 1.45, gy: 1.55 }, { gx: 3.85, gy: 1.55 }, { gx: 6.25, gy: 1.55 }, { gx: 1.35, gy: 4 }, { gx: 3.4, gy: 2.95 }, { gx: 5.3, gy: 4.95 }, { gx: 0.5, gy: 2.1 }, { gx: 5.75, gy: 4.25 }, { gx: 5.85, gy: 5.45 }, { gx: 7.5, gy: 5.75 }, { gx: 4.1, gy: 5.8 }, { gx: 0.42, gy: 5.12 }];
		for (const up of sets) {
			const cat = catSpots(up).map((c) => c.floor ?? c);
			for (const p of [...spots, ...cat]) expect(inFurniture(p, up), `${up.join()} ${p.gx}:${p.gy}`).toBe(false);
			const all = [...spots, ...cat];
			for (const a of all) for (const b of all) {
				if (a === b) continue;
				let from: { gx: number; gy: number } = a;
				for (const p of findPath(a, b, up)) {
					for (let i = 1; i < 20; i++) {
						const q = { gx: from.gx + ((p.gx - from.gx) * i) / 20, gy: from.gy + ((p.gy - from.gy) * i) / 20 };
						expect(inFurniture(q, up), `${up.join()} ${a.gx}:${a.gy} → ${b.gx}:${b.gy} через ${q.gx}:${q.gy}`).toBe(false);
					}
					from = p;
				}
			}
		}
	});
});

describe('події', () => {
	it('тривога: виходять усі, і клієнт; кіт чекає біля дверей; після відбою повертаються', async () => {
		const { office, run } = await mk({ clientInOffice: true, cat: {} });
		run(8);
		expect(who(office)).toEqual(['client', 'copywriter', 'designer', 'strategist']);
		office.update(input({ clientInOffice: true, cat: {}, alert: true }));
		run(10);
		expect(who(office)).toEqual([]);
		expect(office.anchor('client')).toBeNull();
		expect([office.cat.gx, office.cat.gy]).toEqual([1.15, 5.05]);
		office.update(input({ clientInOffice: true, cat: {} }));
		run(12);
		expect(who(office)).toEqual(['client', 'copywriter', 'designer', 'strategist']);
	});
	it('зі зменшеним рухом тривога теж спорожняє офіс, а відбій повертає', async () => {
		const { office, run } = await mk({ reducedMotion: true, cat: {} });
		office.update(input({ reducedMotion: true, cat: {}, alert: true }));
		run(1);
		expect(who(office)).toEqual([]);
		office.update(input({ reducedMotion: true, cat: {} }));
		run(1);
		expect(who(office)).toEqual(['copywriter', 'designer', 'strategist']);
	});
	it('хворого нема одразу, решта на місці', async () => {
		const { office } = await mk({ sick: ['designer'] });
		expect(who(office)).toEqual(['copywriter', 'strategist']);
	});
	it('сонні йдуть повільніше, на вихідний — як усі', async () => {
		const { office } = await mk({ vibe: 'tired' });
		const slow = office.pace();
		office.update(input({ vibe: 'fresh' }));
		expect(slow).toBeLessThan(office.pace());
		office.update(input({ vibe: 'tired', away: true }));
		expect(office.pace()).toBe(2.2);
	});
});

describe('кіт', () => {
	it('за десять хвилин буває всюди, не ходить крізь меблі й не лізе на зайняте крісло', async () => {
		const { inFurniture } = await import('./office');
		const agents = { strategist: agent({ spot: 'armchair' }), copywriter: agent(), designer: agent() };
		const { office, run } = await mk({ cat: {}, agents });
		const seen = new Set<number>(), modes = new Set<string>();
		run(600, () => {
			const c = office.cat;
			if (!c.path.length && !c.jump) seen.add(c.spot);
			modes.add(c.jump ? 'jump' : c.path.length ? 'walk' : c.sleep ? 'sleep' : 'sit');
			if (c.h === 0 && !c.jump) expect(inFurniture(c), `${c.gx}:${c.gy}`).toBe(false);
		});
		expect([...modes].sort()).toEqual(['jump', 'sit', 'sleep', 'walk']);
		expect([...seen].sort()).toEqual([0, 1, 3, 4, 5]);
	});
	it('клік по коту — кіт; без кота клік порожній; погладили — мружиться', async () => {
		const { office, run } = await mk({ cat: { petted: false } });
		const p = office.screenOf(office.cat.gx, office.cat.gy, 5);
		expect(office.thing(p.x, p.y)).toBe('cat');
		run(1);
		office.update(input({ cat: { petted: true } }));
		expect(office.pettedAt).toBe(office.t);
		office.update(input());
		expect(office.thing(p.x, p.y)).toBeNull();
	});
	it('крісло замінили диваном — кіт переходить, а не висить у повітрі', async () => {
		const { office, run } = await mk({ cat: {} });
		office.catGo(2);
		run(12);
		expect(office.cat.h).toBe(11);
		office.update(input({ cat: {}, upgrades: ['sofa'] }));
		office.cat.until = 1e9;
		run(12);
		expect([office.cat.gx, office.cat.gy, office.cat.h]).toEqual([0.58, 3.2, 10]);
	});
});

describe('люди', () => {
	it('кожен на своєму місці, ніхто за столом нарад не стоїть за чужою спиною', async () => {
		const table = Object.fromEntries(ROLES.map((r) => [r, agent({ spot: 'table' })]));
		const { office, run } = await mk({ agents: table, clientInOffice: true });
		run(10);
		const boxes = office.people().map((p: any) => p.box);
		for (const a of boxes) for (const b of boxes) if (a !== b) expect(a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t).toBe(false);
	});
	it('клієнт іде від дверей до столу, нікого не затуляючи, без підпису дорогою; підписи всіх читаються', async () => {
		const table = Object.fromEntries(ROLES.map((r) => [r, agent({ spot: 'table' })]));
		const { office, run } = await mk({ agents: table }, 390, 360);
		office.setView({ fill: true });
		run(10);
		expect(office.clientWalking).toBe(false);
		office.update(input({ agents: table, clientInOffice: true }));
		expect(office.clientWalking).toBe(true);
		const over = (a: any, b: any) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
		run(8, () => {
			const people = office.people(), client = people.find((p: any) => p.who === 'client');
			if (!client) return;
			if (office.pos.client.path?.length) expect(client.tag).toBeUndefined();
			const area = (client.box.r - client.box.l) * (client.box.b - client.box.t);
			for (const p of people) if (p !== client) expect(over(client.box, p.box) / area, p.who).toBeLessThan(0.05);
		});
		expect(office.clientWalking).toBe(false);
		const tags = office.people().map((p: any) => p.tag);
		expect(tags.every(Boolean)).toBe(true);
		for (const a of tags) for (const b of tags) if (a !== b) expect(over(a, b)).toBe(0);
	});
	it('злий значок над клієнтом — не тоді, коли він каже бадьорій команді, що поступається', async () => {
		const tall = async (vibe: string) => {
			const { office, run } = await mk({ clientInOffice: true, speaking: ['client'], clientMood: 45, vibe });
			run(8);
			const { t, b } = office.people().find((p: any) => p.who === 'client').box;
			return b - t;
		};
		const fresh = await tall('fresh');
		expect(await tall('normal')).toBeGreaterThan(fresh);
		expect(await tall('tired')).toBeGreaterThan(fresh);
	});
});
