import { describe, expect, it } from 'vitest';
import { completePicks, energyOf, needFor, needOf, needsCringe, needsHint, outlook, pickMood, vibeOf, type PickRule } from './picks';
import type { Burnout, Vibe } from './types';

const all = (n: number): Burnout => ({ strategist: n, copywriter: n, designer: n });
const N = [1, 2, 3, 4, 5];

describe('енергія команди', () => {
	it('скільки кави не пий, енергія та сама', () => {
		const morale = all(50), burnout = all(20);
		const before = energyOf(morale, burnout);
		for (let i = 1; i <= 40; i++) expect(energyOf(all(50 + i), all(20 + i))).toBe(before);
	});
	it('пороги: 65 і вище — бадьорі, нижче 45 — сонні', () => {
		expect(vibeOf(all(70), all(40))).toBe('fresh');
		expect(vibeOf(all(69), all(41))).toBe('normal');
		expect(vibeOf(all(45), all(55))).toBe('normal');
		expect(vibeOf(all(44), all(56))).toBe('tired');
	});
	it('один вигорілий — сонні всі, хоч енергія висока', () => {
		const burnout = { ...all(0), designer: 85 };
		expect(energyOf(all(100), burnout)).toBeGreaterThanOrEqual(65);
		expect(vibeOf(all(100), burnout)).toBe('tired');
		expect(vibeOf(all(100), { ...burnout, designer: 84 })).toBe('fresh');
	});
});

describe('скільки правок обовʼязкові', () => {
	it.each<[Vibe, number[]]>([['fresh', [1, 1, 1, 2, 2]], ['normal', [1, 2, 2, 2, 3]], ['tired', [1, 2, 3, 3, 4]]])('%s: n = 1..5', (vibe, want) => {
		expect(N.map((n) => needOf(n, vibe))).toEqual(want);
	});
	it('n = 7 і старий виклик без настрою', () => {
		expect(needOf(7, 'fresh')).toBe(3);
		expect(needOf(7)).toBe(4);
		expect(needOf(7, 'tired')).toBe(6);
	});
	it('бадьорим не треба ніколи більше, ніж звичайним, а тим — ніж сонним', () => {
		for (const n of [1, 2, 3, 4, 5, 6, 7]) for (let c = 0; c <= n; c++) {
			expect(needOf(n, 'fresh', c)).toBeLessThanOrEqual(needOf(n, 'normal', c));
			expect(needOf(n, 'normal', c)).toBeLessThanOrEqual(needOf(n, 'tired', c));
		}
	});
	it('кринжова обовʼязкова всім, крім бадьорих', () => {
		expect(needsCringe('fresh', 2)).toBe(false);
		expect(needsCringe('normal', 1)).toBe(true);
		expect(needsCringe('tired', 1)).toBe(true);
		for (const v of ['fresh', 'normal', 'tired'] as const) expect(needsCringe(v, 0)).toBe(false);
	});
});

describe('вибір правок', () => {
	it('бадьора команда завжди може вберегти ідею: клієнт задоволений без жодної кринжової', () => {
		for (const n of N) for (let c = 0; c <= n; c++) {
			const cringe = Array.from({ length: c }, (_, i) => i);
			const safe = Array.from({ length: n - c }, (_, i) => c + i);
			expect(pickMood(42, n, safe, cringe, { vibe: 'fresh' }).ok).toBe(true);
		}
		// єдина правка — кринжова: можна не брати нічого
		expect(pickMood(42, 1, [], [0], { vibe: 'fresh' })).toMatchObject({ ok: true, need: 0, k: 0 });
	});
	it('звичайна: без кринжової клієнт не задоволений, навіть якщо взяти багато', () => {
		expect(pickMood(42, 6, [0, 1, 2, 3], [5]).ok).toBe(false);
		expect(pickMood(42, 6, [0, 1, 5], [5]).ok).toBe(true);
		expect(pickMood(42, 6, [0, 1, 5], [5]).mood).toBeGreaterThanOrEqual(65);
		expect(pickMood(42, 6, [0], [5]).mood).toBeLessThanOrEqual(55);
	});
	it('сонна: до трьох правок — усі, далі пробачає одну, але не кринжову', () => {
		for (const n of N) {
			const every = Array.from({ length: n }, (_, i) => i);
			expect(pickMood(42, n, every, [0], { vibe: 'tired' }).ok).toBe(true);
			expect(pickMood(42, n, every.slice(0, -1), [0], { vibe: 'tired' }).ok).toBe(n > 3);
			expect(pickMood(42, n, every.slice(1), [0], { vibe: 'tired' }).ok).toBe(false);
		}
	});
	it('повтори й вигадані номери не рахуються', () => {
		expect(pickMood(42, 4, [1, 1, 9, -1], [], { vibe: 'normal' })).toMatchObject({ k: 1, ok: false });
	});
	it('двоє вирішують: суперечлива пара — одне місце, обоє мають бути почуті', () => {
		const rule = { by: [0, 1, 0, 1] as (0 | 1)[], clash: [0, 1] as [number, number] };
		expect(pickMood(42, 4, [0, 3], [], rule)).toMatchObject({ ok: true, need: 2 });
		expect(pickMood(42, 4, [0, 1, 3], [], rule).ok).toBe(false);
		expect(pickMood(42, 4, [0, 2], [], rule).ok).toBe(false);
	});
});

/** Усі кола, які бувають: до семи правок, скільки завгодно кринжових, кожен настрій, сам чи вдвох. */
function* rounds(): Generator<{ n: number; cringe: number[]; rule: PickRule }> {
	for (const vibe of ['fresh', 'normal', 'tired'] as const) for (let n = 1; n <= 7; n++) for (let c = 0; c <= n; c++) {
		const cringe = Array.from({ length: c }, (_, i) => i);
		yield { n, cringe, rule: { vibe } };
		// Пара — дві страшні перші, далі в кожного є безпечна.
		if (c >= 2 && n - c >= 2) yield { n, cringe, rule: { vibe, clash: [0, 1], by: Array.from({ length: n }, (_, i) => (i % 2) as 0 | 1) } };
	}
}
const subsets = (n: number) => Array.from({ length: 2 ** n }, (_, m) => Array.from({ length: n }, (_, i) => i).filter((i) => m & (1 << i)));

describe('шкала настрою не видає кринжову', () => {
	it('замінив дрібницю на кринжову — шкала майже не рухнулась', () => {
		// Узято стільки, скільки сказано, але без серйозної: до задоволеного — один крок шкали, а не стрибок.
		expect(pickMood(45, 5, [0, 1, 2], [4]).mood).toBeGreaterThanOrEqual(60);
		expect(pickMood(45, 5, [0, 1, 4], [4]).mood - pickMood(45, 5, [0, 1, 2], [4]).mood).toBeLessThanOrEqual(5);
	});
	it('поки обовʼязкових бракує, кожна галочка додає порівну', () => {
		for (const base of [34, 45]) for (const i of [0, 1, 2, 3, 4]) expect(pickMood(base, 5, [i], [4]).mood).toBe(base + 6);
	});
});

describe('самого числа мало — клієнт має це сказати', () => {
	it('підказка є рівно тоді, коли стільки ж правок можна взяти й не вгадати', () => {
		for (const { n, cringe, rule } of rounds()) {
			if (rule.by) continue;
			const need = needFor(n, cringe.length, rule);
			const trap = subsets(n).some((p) => p.length === need && !pickMood(45, n, p, cringe, rule).ok);
			expect(needsHint(n, cringe.length, rule), JSON.stringify({ n, cringe, rule })).toBe(trap);
		}
	});
});

describe('не почули вдруге: він дописує сам', () => {
	it('після дописаного він завжди мав би бути задоволений, узяте гравцем лишається, зайвого нема', () => {
		for (const { n, cringe, rule } of rounds()) for (const p of subsets(n)) {
			if (rule.clash?.every((i) => p.includes(i))) continue;
			const out = completePicks(n, p, cringe, rule);
			const at = JSON.stringify({ n, cringe, rule, p, out });
			expect(p.every((i) => out.includes(i)), at).toBe(true);
			expect(pickMood(45, n, out, cringe, rule).ok, at).toBe(true);
			if (pickMood(45, n, p, cringe, rule).ok) expect(out, at).toEqual(p);
			else expect(out.length, at).toBeLessThanOrEqual(Math.max(p.length, needFor(n, cringe.length, rule)) + 2);
		}
	});
	it('першими — непочуті: вони стоять на початку списку', () => {
		expect(completePicks(5, [4], [2], { vibe: 'normal' })).toEqual([0, 2, 4]);
	});
});

describe('що видно у вікні правок', () => {
	it('шкала й текст не видають кринжову: однакова кількість галочок виглядає однаково', () => {
		for (const { n, cringe, rule } of rounds()) {
			if (rule.by) continue;
			const seen = new Map<number, string>();
			for (const p of subsets(n)) {
				const look = JSON.stringify(outlook(45, n, p, cringe, rule));
				expect(seen.get(p.length) ?? look, JSON.stringify({ n, cringe, rule, p })).toBe(look);
				seen.set(p.length, look);
			}
		}
	});
	it('не обіцяє зайвого: «ок» лише тоді, коли клієнт справді задоволений, і мовчить лише тоді', () => {
		for (const { n, cringe, rule } of rounds()) for (const p of subsets(n)) {
			if (rule.clash?.every((i) => p.includes(i))) continue;
			const { state } = outlook(45, n, p, cringe, rule), { ok } = pickMood(45, n, p, cringe, rule);
			const at = JSON.stringify({ n, cringe, rule, p, state });
			if (state === 'ok') expect(ok, at).toBe(true);
			if (state === 'few' || state === 'unheard') expect(ok, at).toBe(false);
		}
	});
});
