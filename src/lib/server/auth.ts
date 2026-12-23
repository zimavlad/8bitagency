import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/** Порівняння без підказок часом відповіді; хеш вирівнює довжину. */
export function safeEqual(a: string, b: string): boolean {
	const h = (s: string) => createHash('sha256').update(s).digest();
	return timingSafeEqual(h(a), h(b));
}

/* ─────────── вхід у гру ─────────── */

/** Один пароль на гру (GAME_PASSWORD). Не задано — вхід відкритий (локальна розробка). */
export const COOKIE = 'agency_session';

const pass = () => process.env.GAME_PASSWORD?.trim() || '';
export const authEnabled = () => !!pass();

/** Кука — підпис паролем, сам пароль у ній не лежить; зміна пароля розлогінює всіх. */
export function token(): string {
	return createHmac('sha256', pass()).update('8bitagency-session').digest('hex');
}

export function validToken(v: string | undefined): boolean {
	if (!authEnabled()) return true;
	return !!v && safeEqual(v, token());
}

export const checkPassword = (input: string) => safeEqual(input, pass());

/* ─────────── режим власника ─────────── */

/** Хто знає OWNER_KEY (без нього — ADMIN_TOKEN), міняє баланс API і не має денного ліміту брифів. */
export const OWNER_COOKIE = 'agency_owner';
export const OWNER_DAYS = 30;
const OWNER_KEY_MIN = 8;

/** Порожньо — ключа нема, режим закритий. Закороткий OWNER_KEY теж закриває: мовчки перейти на інший ключ було б сюрпризом. */
export function ownerKey(): string {
	const k = process.env.OWNER_KEY?.trim() || process.env.ADMIN_TOKEN?.trim() || '';
	return k.length >= OWNER_KEY_MIN ? k : '';
}

export function checkOwnerKey(input: string): boolean {
	const k = ownerKey();
	return !!k && safeEqual(input.trim(), k);
}

const sign = (exp: string) => createHmac('sha256', ownerKey()).update(`8bitagency-owner:${exp}`).digest('hex');

/** «Строк.підпис»: строк перевіряє сервер, тож скопійована кука не живе вічно; зміна ключа гасить усі. */
export function ownerToken(now = Date.now()): string {
	const exp = String(now + OWNER_DAYS * 86400_000);
	return `${exp}.${sign(exp)}`;
}

export function isOwner(v: string | undefined, now = Date.now()): boolean {
	const m = v && ownerKey() ? /^(\d{1,15})\.([0-9a-f]{64})$/.exec(v) : null;
	return !!m && safeEqual(m[2], sign(m[1])) && Number(m[1]) > now;
}

/* ─────────── підбір пароля ─────────── */

const TRIES = 10;
const TRY_MS = 15 * 60_000;
export const LOCKED = 'Забагато спроб. Зачекай 15 хвилин.';
const misses = new Map<string, { n: number; since: number }>();

/** Після десяти промахів з однієї адреси наступні спроби не перевіряємо взагалі, навіть правильні. */
export function locked(who: string, now = Date.now()): boolean {
	const m = misses.get(who);
	if (m && now - m.since > TRY_MS) misses.delete(who);
	return (misses.get(who)?.n ?? 0) >= TRIES;
}

export function noteMiss(who: string, now = Date.now()) {
	if (locked(who, now)) return;
	if (misses.size > 5000) for (const [k, m] of misses) if (now - m.since > TRY_MS) misses.delete(k);
	const m = misses.get(who);
	misses.set(who, { n: (m?.n ?? 0) + 1, since: m?.since ?? now });
}

export const forgetMisses = (who: string) => void misses.delete(who);

/** Адреса для лічильника промахів. За проксі без потрібного заголовка SvelteKit кидає помилку — тоді один лічильник на всіх. */
export function addressOf(event: { getClientAddress: () => string }): string {
	try {
		return event.getClientAddress();
	} catch {
		return '?';
	}
}
