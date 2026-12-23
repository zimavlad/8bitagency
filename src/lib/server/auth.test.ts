import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OWNER_DAYS, checkOwnerKey, isOwner, locked, noteMiss, ownerKey, ownerToken, token, validToken } from './auth';

const KEY = 'test-owner-key';
beforeEach(() => {
	vi.stubEnv('OWNER_KEY', KEY);
	vi.stubEnv('ADMIN_TOKEN', '');
	vi.stubEnv('GAME_PASSWORD', '');
});
afterEach(() => vi.unstubAllEnvs());

describe('ключ власника', () => {
	it('без ключа чи з закоротким режим закритий, і порожній ввід не підходить', () => {
		vi.stubEnv('OWNER_KEY', '');
		expect(ownerKey()).toBe('');
		expect(checkOwnerKey('')).toBe(false);
		expect(isOwner(ownerToken())).toBe(false);
		vi.stubEnv('OWNER_KEY', 'short');
		vi.stubEnv('ADMIN_TOKEN', 'long-enough-admin-token');
		expect(checkOwnerKey('short')).toBe(false);
		expect(checkOwnerKey('long-enough-admin-token')).toBe(false);
	});

	it('нема OWNER_KEY — підходить ADMIN_TOKEN; є — лише він', () => {
		vi.stubEnv('ADMIN_TOKEN', 'long-enough-admin-token');
		expect(checkOwnerKey('long-enough-admin-token')).toBe(false);
		expect(checkOwnerKey(KEY)).toBe(true);
		vi.stubEnv('OWNER_KEY', '');
		expect(checkOwnerKey('long-enough-admin-token')).toBe(true);
	});
});

describe('кука власника', () => {
	it('своя проходить, підроблена, обрізана й продовжена — ні', () => {
		const t = ownerToken();
		expect(isOwner(t)).toBe(true);
		const [exp, sig] = t.split('.');
		for (const bad of [undefined, '', 'true', '1', exp, sig, `.${sig}`, `${exp}.`, `${exp}.${'0'.repeat(64)}`, `${Number(exp) + 1}.${sig}`, `${t}0`, t.toUpperCase() + ' ', 'ї'.repeat(40)])
			expect(isOwner(bad), String(bad)).toBe(false);
		// Підпис порожнім ключем — перше, що спробує той, хто читав код.
		expect(isOwner(`${exp}.${createHmac('sha256', '').update(`8bitagency-owner:${exp}`).digest('hex')}`)).toBe(false);
	});

	it('скопійована кука вмирає за строком і зі зміною ключа', () => {
		const t = ownerToken(0);
		expect(isOwner(t, OWNER_DAYS * 86400_000 - 1)).toBe(true);
		expect(isOwner(t, OWNER_DAYS * 86400_000)).toBe(false);
		const now = ownerToken();
		vi.stubEnv('OWNER_KEY', 'another-owner-key');
		expect(isOwner(now)).toBe(false);
	});

	it('кука входу в гру не робить власником, навіть якщо пароль і ключ однакові', () => {
		vi.stubEnv('GAME_PASSWORD', KEY);
		expect(validToken(token())).toBe(true);
		expect(isOwner(token())).toBe(false);
		expect(validToken(ownerToken())).toBe(false);
	});
});

it('підбір: десять промахів — і чверть години тиші саме для цієї адреси', () => {
	for (let i = 0; i < 10; i++) {
		expect(locked('owner:a', 1000)).toBe(false);
		noteMiss('owner:a', 1000);
	}
	expect(locked('owner:a', 1000)).toBe(true);
	expect(locked('owner:b', 1000)).toBe(false);
	expect(locked('owner:a', 1000 + 15 * 60_000 + 1)).toBe(false);
});

describe('пачка одночасних спроб', () => {
	it.each([
		['пароль гри', () => import('../../routes/login/+page.server'), 'default', 'password'],
		['ключ власника', () => import('../../routes/owner/+page.server'), 'enter', 'key']
	] as const)('%s: перевіряємо не більше десяти, решта — «зачекай»', async (_, load, action, field) => {
		vi.stubEnv('GAME_PASSWORD', 'game-password');
		const { actions } = await load();
		const run = (actions as Record<string, (e: never) => Promise<{ status: number }>>)[action];
		const who = `10.0.0.${field.length}`;
		const got = await Promise.all(Array.from({ length: 40 }, (_, i) => {
			const body = new FormData();
			body.set(field, `guess-number-${i}`);
			return run({ request: new Request('http://x/', { method: 'POST', body }), cookies: { set: () => undefined }, url: new URL('http://x/'), getClientAddress: () => who } as never);
		}));
		expect(got.filter((r) => r.status === 401)).toHaveLength(10);
		expect(got.filter((r) => r.status === 429)).toHaveLength(30);
	});
});
