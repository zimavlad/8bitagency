import type { Rect } from './office';

/**
 * Де поставити бабл: поруч з тим, хто говорить, але не на людях, не на інших баблах і не на кнопках.
 * Перебираємо сітку місць і беремо найдешевше: ціна — відстань до голови мовця плюс штраф за перекриття.
 */
export interface Spot { l: number; t: number }
/** Мовець: x — середина, top — верх голови, bottom — низ підпису під ногами. */
export interface Head { x: number; top: number; bottom: number }

const cover = (a: Rect, b: Rect, m: number) => Math.max(0, Math.min(a.r, b.r + m) - Math.max(a.l, b.l - m)) * Math.max(0, Math.min(a.b, b.b + m) - Math.max(a.t, b.t - m));
const STEP = 12;
/** Скільки має виграти нове місце, щоб бабл переїхав: інакше він тремтить слідом за кожним кроком. */
const STAY = 70;

/** Чи проходить відрізок крізь прямокутник. */
function crosses(x1: number, y1: number, x2: number, y2: number, r: Rect): boolean {
	let from = 0, to = 1;
	for (const [p, d, lo, hi] of [[x1, x2 - x1, r.l, r.r], [y1, y2 - y1, r.t, r.b]]) {
		if (!d) { if (p < lo || p > hi) return false; continue; }
		const a = (lo - p) / d, b = (hi - p) / d;
		from = Math.max(from, Math.min(a, b));
		to = Math.min(to, Math.max(a, b));
	}
	return from < to;
}

/** people — усі, кого не можна затуляти, разом з підписами; себе мовець теж не затуляє. */
export function costOf(at: Spot, w: number, h: number, who: Head, people: Rect[], taken: Rect[], limit = Infinity): number {
	const box = { l: at.l, t: at.t, r: at.l + w, b: at.t + h };
	const dx = who.x < box.l + 12 ? box.l + 12 - who.x : who.x > box.r - 12 ? who.x - box.r + 12 : 0;
	// над головою — як у коміксі; збоку гірше, під ногами — лише коли більше ніде
	const above = box.b <= who.top, below = box.t >= who.bottom;
	const dy = above ? who.top - box.b : below ? box.t - who.bottom + 90 : Math.abs((box.t + box.b) / 2 - who.top - 10) * 0.5 + 25;
	let c = Math.hypot(dx, dy) + Math.abs(box.l + w / 2 - who.x) * 0.05;
	// вже задалеко — перекриття можна не рахувати: місць тисячі, і це щокадру
	if (c >= limit) return c;
	for (const p of people) { const a = cover(box, p, 2); if (a) c += 500 + a * 0.4; }
	for (const p of taken) { const a = cover(box, p, 5); if (a) c += 1200 + a; }
	// себе бабл закрив: хвостик веде в порожнє, і не видно, хто говорить
	if (cover(box, { l: who.x - 6, r: who.x + 6, t: who.top, b: who.bottom }, 0)) return c + 900;
	// між баблом і головою стоїть інший — слова читаються як його
	const { from, to } = tailOf(at, w, h, who);
	const self = (p: Rect) => p.l <= who.x && p.r >= who.x && p.t < who.bottom && p.b > who.top;
	for (const p of people) if (!self(p) && crosses(from.x, from.y, to.x, to.y, p)) c += 350;
	return c;
}

/** Найкраще місце і його ціна: за нею вибирають між широким і вузьким баблом. */
export function findSpot(w: number, h: number, who: Head, people: Rect[], taken: Rect[], area: Rect, prev?: Spot): { spot: Spot; cost: number } {
	const maxL = Math.max(area.l, area.r - w), maxT = Math.max(area.t, area.b - h);
	const fit = (s: Spot): Spot => ({ l: Math.min(maxL, Math.max(area.l, s.l)), t: Math.min(maxT, Math.max(area.t, s.t)) });
	let best = fit({ l: who.x - w / 2, t: who.top - h - 6 });
	let cost = costOf(best, w, h, who, people, taken);
	// просто над головою вільно — далі не шукаємо
	if (cost > 40) {
		// сітка плюс місця впритул до країв: у вузьку щілину між кнопками й головою сітка не влучає
		const L = new Set<number>(), T = new Set<number>();
		for (let l = area.l; l < maxL; l += STEP) L.add(l);
		for (let t = area.t; t < maxT; t += STEP) T.add(t);
		const near = (r: Rect, m: number) => { L.add(r.l - w - m).add(r.r + m); T.add(r.t - h - m).add(r.b + m); };
		for (const p of people) near(p, 2);
		for (const p of taken) near(p, 5);
		L.add(best.l).add(maxL);
		T.add(who.top - h - 1).add(who.bottom + 1).add(maxT);
		for (const t of T) for (const l of L) {
			if (l < area.l || l > maxL || t < area.t || t > maxT) continue;
			const c = costOf({ l, t }, w, h, who, people, taken, cost);
			if (c < cost) { cost = c; best = { l, t }; }
		}
	}
	if (prev) {
		const p = fit(prev), c = costOf(p, w, h, who, people, taken);
		if (c <= cost + STAY) return { spot: p, cost: c };
	}
	return { spot: best, cost };
}

export function placeBubble(w: number, h: number, who: Head, people: Rect[], taken: Rect[], area: Rect, prev?: Spot): Spot {
	return findSpot(w, h, who, people, taken, area, prev).spot;
}

/** Хвостик: з якого боку бабла, де саме на цьому боці (px від його краю) і точка голови, до якої він веде. */
export function tailOf(at: Spot, w: number, h: number, who: Head): { side: 'b' | 't' | 'l' | 'r'; at: number; from: { x: number; y: number }; to: { x: number; y: number } } {
	const edge = (v: number, len: number) => Math.min(Math.max(v, 14), Math.max(14, len - 14));
	if (at.t + h <= who.top + 4) { const x = edge(who.x - at.l, w); return { side: 'b', at: x, from: { x: at.l + x, y: at.t + h + 5 }, to: { x: who.x, y: who.top } }; }
	const mid = who.top + (who.bottom - who.top) * 0.35;
	if (at.t >= who.bottom - 4) { const x = edge(who.x - at.l, w); return { side: 't', at: x, from: { x: at.l + x, y: at.t - 5 }, to: { x: who.x, y: who.bottom } }; }
	const y = edge(mid - at.t, h);
	return at.l > who.x ? { side: 'l', at: y, from: { x: at.l - 5, y: at.t + y }, to: { x: who.x + 6, y: mid } } : { side: 'r', at: y, from: { x: at.l + w + 5, y: at.t + y }, to: { x: who.x - 6, y: mid } };
}
