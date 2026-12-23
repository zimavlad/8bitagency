/** Випадковість із зерна: той самий бриф завжди грає однаково. 0 ≤ x < 1. */
export function chance(seed: string): number {
	let h = 2166136261;
	for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
	return ((h >>> 0) % 1000) / 1000;
}

export const pickOne = <T>(pool: readonly T[], seed: string): T => pool[Math.floor(chance(seed) * pool.length)];

/** k різних зі списку. */
export function pickSome<T>(pool: readonly T[], k: number, seed: string): T[] {
	const out: T[] = [];
	for (let i = 0; out.length < Math.min(k, pool.length) && i < 60; i++) {
		const x = pickOne(pool, `${seed}:${i}`);
		if (!out.includes(x)) out.push(x);
	}
	return out;
}
