import { describe, expect, it } from 'vitest';
import type { Rect } from './office';
import { findSpot, placeBubble, tailOf, type Head } from './bubbles';

const hit = (a: Rect, b: Rect) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
const box = (s: { l: number; t: number }, w: number, h: number): Rect => ({ l: s.l, t: s.t, r: s.l + w, b: s.t + h });
/** Четверо довкола столу; k — масштаб арту (комп ×3, телефон ×1,5). */
const crowd = (k: number, dx: number, dy: number) =>
	([[118, 170], [198, 178], [240, 213], [146, 210]] as const).map(([x, y]) => ({ l: (x - 9) * k + dx, r: (x + 9) * k + dx, t: (y - 34) * k + dy, b: (y + 2) * k + dy }));
const headOf = (r: Rect): Head => ({ x: (r.l + r.r) / 2, top: r.t, bottom: r.b });

describe('бабли', () => {
	it('сам у кімнаті — рівно над головою', () => {
		const who = { l: 380, r: 420, t: 400, b: 500 };
		const s = placeBubble(200, 60, headOf(who), [who], [], { l: 6, t: 6, r: 900, b: 700 });
		expect(s).toEqual({ l: 300, t: 334 });
		expect(tailOf(s, 200, 60, headOf(who)).side).toBe('b');
	});

	for (const [name, k, dx, dy, area, w, h] of [
		['компʼютер', 3, -30, -5, { l: 6, t: 6, r: 980, b: 800 }, 230, 96],
		['телефон', 1.5, -73, -10, { l: 6, t: 6, r: 384, b: 380 }, 310, 58]
	] as [string, number, number, number, Rect, number, number][])
		it(`${name}: четверо біля столу — двоє говорять, жодного обличчя не закрито`, () => {
			const people = crowd(k, dx, dy);
			for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
				if (a === b) continue;
				const tools = { l: 10, t: 10, r: 180, b: 42 };
				const one = box(placeBubble(w, h, headOf(people[a]), people, [tools], area), w, h);
				const two = box(placeBubble(w, h, headOf(people[b]), people, [tools, one], area), w, h);
				for (const p of people) { expect(hit(one, p)).toBe(false); expect(hit(two, p)).toBe(false); }
				expect(hit(one, two)).toBe(false);
				expect(hit(one, tools) || hit(two, tools)).toBe(false);
				for (const q of [one, two]) { expect(q.l).toBeGreaterThanOrEqual(area.l); expect(q.r).toBeLessThanOrEqual(area.r); expect(q.b).toBeLessThanOrEqual(area.b); }
			}
		});

	it('не стрибає, поки старе місце майже таке ж добре, і переїжджає, коли на нього хтось став', () => {
		const who = { l: 380, r: 420, t: 400, b: 500 }, area = { l: 6, t: 6, r: 900, b: 700 };
		const prev = { l: 280, t: 325 };
		expect(placeBubble(200, 60, headOf(who), [who], [], area, prev)).toEqual(prev);
		const other = { l: 300, r: 340, t: 340, b: 440 };
		const s = placeBubble(200, 60, headOf(who), [who, other], [], area, prev);
		expect(hit(box(s, 200, 60), other)).toBe(false);
	});

	it('бабл більший за місце — лишається в межах зверху зліва, без зациклення', () => {
		expect(placeBubble(500, 400, { x: 100, top: 100, bottom: 150 }, [], [], { l: 6, t: 6, r: 300, b: 200 })).toEqual({ l: 6, t: 6 });
	});

	/** Телефон 390 px, стіл нарад: копірайтер і дизайнер один під одним, з підписами. */
	const phone = () => {
		const man = (x: number, y: number) => ({ l: x - 13.5, r: x + 13.5, t: y - 54, b: y + 3 });
		const tag = (x: number, y: number) => ({ l: x - 30, r: x + 30, t: y + 5, b: y + 20 });
		const at = { strategist: [80, 215], copywriter: [175, 234], designer: [170, 304], client: [97, 299] } as const;
		return { at, men: Object.fromEntries(Object.entries(at).map(([k, [x, y]]) => [k, man(x, y)])) as Record<keyof typeof at, Rect>, tags: Object.values(at).map(([x, y]) => tag(x, y)), tools: { l: 10, t: 10, r: 175, b: 42 } };
	};
	const area = { l: 6, t: 6, r: 384, b: 360 };

	it('390 px: дві репліки не закривають ні людей, ні підписів, ні того, хто говорить', () => {
		const { men, tags, tools } = phone();
		const people = [...Object.values(men), ...tags];
		// як на екрані: спершу звичайна форма, нема місця — вузька
		const put = (who: keyof typeof men, taken: Rect[]) => {
			const forms = ([[310, 48], [168, 80]] as const).map(([w, h]) => ({ w, h, ...findSpot(w, h, headOf(men[who]), people, taken, area) }));
			const f = forms.sort((a, b) => a.cost - b.cost)[0];
			return { f, r: box(f.spot, f.w, f.h) };
		};
		for (const [a, b] of [['strategist', 'copywriter'], ['copywriter', 'designer'], ['strategist', 'designer']] as const) {
			const one = put(a, [tools]), two = put(b, [tools, one.r]);
			for (const { r } of [one, two]) for (const p of people) expect(hit(r, p), `${a}, ${b}`).toBe(false);
			expect(hit(one.r, two.r)).toBe(false);
			// репліка копірайтера під дизайнером читалась би як дизайнерова
			for (const [who, { f, r }] of [[a, one], [b, two]] as const) {
				const t = tailOf(f.spot, f.w, f.h, headOf(men[who]));
				const mid = { x: (t.from.x + t.to.x) / 2, y: (t.from.y + t.to.y) / 2 };
				for (const [k, p] of Object.entries(men)) if (k !== who) expect(hit({ l: mid.x, r: mid.x + 1, t: mid.y, b: mid.y + 1 }, p), `${who} крізь ${k}, ${JSON.stringify(r)}`).toBe(false);
			}
		}
	});

	it('у вузьку щілину між кнопками й головою бабл стає впритул, а не лягає на мовця', () => {
		const who = { l: 126, r: 154, t: 115, b: 172 }, tools = { l: 10, t: 10, r: 175, b: 42 };
		const s = placeBubble(310, 64, headOf(who), [who], [tools], area);
		expect(hit(box(s, 310, 64), who)).toBe(false);
		expect(s.t + 64).toBeLessThanOrEqual(who.t);
	});
});
