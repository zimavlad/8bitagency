import { ROLES, VIBE_BURNOUT_EDGE, VIBE_FRESH_MIN, VIBE_TIRED_BELOW, type Burnout, type Vibe } from './types';

/**
 * «Відстояти»: скільки правок клієнта обовʼязкові, вирішує те, якою він бачить команду.
 * Бадьорій поступається, сонній — ні. Робота команди від цього не міняється, міняється лише він.
 * Одне джерело для сервера й вікна з галочками: і настрій наживо, і рішення рахує цей файл.
 */

const avg = (b: Burnout) => ROLES.reduce((n, r) => n + b[r], 0) / ROLES.length;

/** Мораль і спокій порівну: кава (+1 мораль, +1 стрес) енергії не додає, скільки її не пий. */
export function energyOf(morale: Burnout, burnout: Burnout): number {
	return Math.round(0.5 * avg(morale) + 0.5 * (100 - avg(burnout)));
}

export function vibeOf(morale: Burnout, burnout: Burnout): Vibe {
	const energy = energyOf(morale, burnout);
	if (energy < VIBE_TIRED_BELOW || ROLES.some((r) => burnout[r] >= VIBE_BURNOUT_EDGE)) return 'tired';
	return energy >= VIBE_FRESH_MIN ? 'fresh' : 'normal';
}

/**
 * Скільки з n правок обовʼязкові. Бадьорі можуть не брати жодної «кринжової» — ідею завжди можна вберегти,
 * тож коли крім кринжової нічого нема, обовʼязкових нуль.
 */
export function needOf(n: number, vibe: Vibe = 'normal', cringeCount = 0): number {
	if (vibe === 'fresh') return Math.min(Math.ceil(n / 3), Math.max(0, n - cringeCount));
	if (vibe === 'tired') return n <= 3 ? n : n - 1;
	return Math.min(n, Math.max(2, Math.ceil(n / 2)));
}

/** Чи мусить серед узятих бути хоч одна «кринжова» — та, що бʼє по ідеї. Котра саме, знає лише гра. */
export function needsCringe(vibe: Vibe, cringeCount: number): boolean {
	return vibe !== 'fresh' && cringeCount > 0;
}

/** Рівень 3, двоє вирішують: чия кожна вимога і яка пара суперечить одна одній (узяти можна лише одну). */
export interface PickRule {
	vibe?: Vibe;
	by?: (0 | 1)[];
	clash?: [number, number];
}

/** Скільки обовʼязкових у цьому колі: пара, що суперечить, — одне місце, а з двох, хто вирішує, кожен має щось отримати. */
export function needFor(n: number, cringeCount: number, rule: PickRule = {}): number {
	const need = needOf(rule.clash ? n - 1 : n, rule.vibe ?? 'normal', cringeCount);
	return rule.by && need ? Math.max(need, new Set(rule.by).size) : need;
}

export function pickMood(base: number, n: number, picks: number[], cringe: number[] = [], rule: PickRule = {}): { mood: number; ok: boolean; k: number; need: number; needCringe: boolean } {
	const vibe = rule.vibe ?? 'normal';
	const got = new Set(picks.filter((i) => Number.isInteger(i) && i >= 0 && i < n));
	const k = got.size;
	const hit = cringe.some((i) => got.has(i));
	const need = needFor(n, cringe.length, rule);
	const needCringe = needsCringe(vibe, cringe.length);
	const both = !!rule.clash && rule.clash.every((i) => got.has(i));
	const heard = !rule.by || !need || ([0, 1] as const).every((who) => !rule.by!.includes(who) || [...got].some((i) => rule.by![i] === who));
	const ok = k >= need && (!needCringe || hit) && !both && heard;
	// Шкала росте від кожної галочки однаково: стрибок на одній видав би, котра з правок кринжова.
	const raw = base + k * 6;
	return { mood: Math.round(ok ? Math.min(95, Math.max(65, raw)) : Math.max(5, Math.min(k >= need ? 64 : 55, raw))), ok, k, need, needCringe };
}

/**
 * Що про вибір можна сказати гравцеві, не видавши, котра з правок «кринжова».
 * maybe — число набрано, а чи є серед узятих серйозна, знає лише гра: тоді й настрій, і текст однакові за будь-якої відповіді.
 */
export type Outlook = 'few' | 'unheard' | 'maybe' | 'ok';
export function outlook(base: number, n: number, picks: number[], cringe: number[] = [], rule: PickRule = {}): { mood: number; state: Outlook } {
	const pm = pickMood(base, n, picks, cringe, rule);
	if (pm.k < pm.need) return { mood: pm.mood, state: 'few' };
	if (rule.by && pm.need && ([0, 1] as const).some((who) => rule.by!.includes(who) && !picks.some((i) => rule.by![i] === who))) return { mood: Math.min(55, pm.mood), state: 'unheard' };
	if (pm.needCringe && pm.k <= n - cringe.length) return { mood: Math.max(5, Math.min(59, base + pm.k * 6)), state: 'maybe' };
	return { mood: pm.mood, state: pm.ok ? 'ok' : 'few' };
}

/**
 * Самого числа мало: узявши рівно стільки, можна обійтись дрібницями, а клієнт чекає хоч однієї серйозної.
 * Тоді він мусить сказати це вголос, інакше гравець виконав сказане і не розуміє, за що зайве коло.
 */
export function needsHint(n: number, cringeCount: number, rule: PickRule = {}): boolean {
	return needsCringe(rule.vibe ?? 'normal', cringeCount) && needFor(n, cringeCount, rule) <= n - cringeCount;
}

/** Клієнта не почули вдруге: він сам дописує у список те, чого бракує до задоволеного. Спершу серйозну, далі за порядком: непочуті стоять першими. */
export function completePicks(n: number, picks: number[], cringe: number[] = [], rule: PickRule = {}): number[] {
	const out = [...picks];
	const free = (i: number) => !out.includes(i) && !(rule.clash?.includes(i) && rule.clash.some((x) => out.includes(x)));
	const all = Array.from({ length: n }, (_, i) => i);
	for (let pm = pickMood(0, n, out, cringe, rule); !pm.ok; pm = pickMood(0, n, out, cringe, rule)) {
		const deaf = rule.by && pm.need ? ([0, 1] as const).find((who) => rule.by!.includes(who) && !out.some((i) => rule.by![i] === who)) : undefined;
		const want = [
			(i: number) => pm.needCringe && !out.some((x) => cringe.includes(x)) && cringe.includes(i),
			(i: number) => deaf !== undefined && rule.by![i] === deaf,
			() => pm.k < pm.need
		].map((f) => all.find((i) => free(i) && f(i))).find((i) => i !== undefined);
		if (want === undefined) break;
		out.push(want);
	}
	return out.sort((a, b) => a - b);
}
