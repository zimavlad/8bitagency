import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { START_USD, briefsLeft, canSpend, canStart, kyivDay, limitConfig, noteSpend, noteStart, resetLimits, spentToday, unNoteStart } from './limits';

let dir = '';
const ask = (o: Partial<Parameters<typeof canStart>[0]> = {}) => canStart({ player: 'player-one', owner: false, demo: false, activeRuns: 0, ...o })?.code ?? null;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'limits-'));
	for (const k of ['DAILY_USD_CAP', 'PLAYER_BRIEFS_PER_DAY', 'MAX_ACTIVE_RUNS']) vi.stubEnv(k, '');
	vi.useFakeTimers({ now: new Date('2026-12-22T12:00:00Z') });
	resetLimits(dir);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

describe('налаштування', () => {
	it('порожнє й криве — звичайні значення, нуль — справжній нуль', () => {
		expect(limitConfig()).toEqual({ dailyUsdCap: 10, briefsPerDay: 5, maxActiveRuns: 6 });
		vi.stubEnv('DAILY_USD_CAP', '-3');
		vi.stubEnv('PLAYER_BRIEFS_PER_DAY', 'багато');
		vi.stubEnv('MAX_ACTIVE_RUNS', 'Infinity');
		expect(limitConfig()).toEqual({ dailyUsdCap: 10, briefsPerDay: 5, maxActiveRuns: 6 });
		vi.stubEnv('DAILY_USD_CAP', '0');
		vi.stubEnv('PLAYER_BRIEFS_PER_DAY', '2.9');
		expect(limitConfig()).toMatchObject({ dailyUsdCap: 0, briefsPerDay: 2 });
		expect(ask()).toBe('server_cap');
	});
});

describe('старт брифу', () => {
	it('шостий бриф гравця за день — ні, іншому гравцеві й власнику — так', () => {
		for (let i = 0; i < 5; i++) {
			expect(ask()).toBeNull();
			noteStart('player-one');
		}
		expect(canStart({ player: 'player-one', owner: false, demo: false, activeRuns: 0 })).toEqual({ code: 'player_day', message: 'Сьогоднішні брифи скінчились (5 на день). Наступний завтра.' });
		expect(briefsLeft('player-one', false, false)).toBe(0);
		expect(ask({ player: 'player-two' })).toBeNull();
		expect(ask({ owner: true })).toBeNull();
		expect(briefsLeft('player-one', true, false)).toBeNull();
		unNoteStart('player-one');
		expect(ask()).toBeNull();
		expect(briefsLeft('player-one', false, false)).toBe(1);
	});

	it('на кожен бриф, що йде, тримає долар; власник суму сервера не обходить', () => {
		noteSpend(6);
		expect(ask({ activeRuns: 3 })).toBeNull();
		expect(ask({ activeRuns: 4 })).toBe('server_cap');
		expect(ask({ activeRuns: 4, owner: true })).toBe('server_cap');
	});

	it('місць на сервері шість — і в демо; решта меж у демо мовчить', () => {
		expect(ask({ activeRuns: 6, demo: true })).toBe('busy');
		noteSpend(100);
		for (let i = 0; i < 9; i++) noteStart('player-one');
		expect(ask({ demo: true })).toBeNull();
		expect(briefsLeft('player-one', false, true)).toBeNull();
	});

	it('«почав — кинув» під новими куками впирається в денну суму, хоч витрат і не видно', () => {
		let n = 0;
		while (ask({ player: `fresh-${n}` }) === null && n < 1000) {
			noteStart(`fresh-${n}`);
			unNoteStart(`fresh-${n++}`);
		}
		expect(ask({ player: 'fresh-x' })).toBe('server_cap');
		expect(n * START_USD).toBeLessThanOrEqual(10);
	});
});

describe('денний рахунок', () => {
	it('межа діє й на брифи, що вже йдуть; криві суми не рахує', () => {
		noteSpend(NaN);
		noteSpend(-5);
		noteSpend(Infinity);
		expect(spentToday()).toBe(0);
		noteSpend(9.99);
		expect(canSpend()).toBeNull();
		noteSpend(0.01);
		expect(canSpend()).toEqual({ code: 'server_cap', message: 'Денний ліміт сервера вичерпано. Бриф почекає до завтра.' });
	});

	it('переживає перезапуск сервера', () => {
		noteSpend(9.5);
		noteStart('player-one');
		resetLimits(dir);
		expect(spentToday()).toBe(9.5);
		expect(briefsLeft('player-one', false, false)).toBe(4);
		expect(ask()).toBe('server_cap');
	});

	it('обнуляється опівночі за Києвом, а не за Гринвічем', () => {
		expect(kyivDay(new Date('2026-12-22T21:59:59Z'))).toBe('2026-12-22');
		expect(kyivDay(new Date('2026-12-22T22:00:00Z'))).toBe('2026-12-23');
		expect(kyivDay(new Date('2026-07-01T21:00:00Z'))).toBe('2026-07-02');
		noteSpend(10);
		noteStart('player-one');
		vi.setSystemTime(new Date('2026-12-22T21:59:00Z'));
		expect(canSpend()).not.toBeNull();
		vi.setSystemTime(new Date('2026-12-22T22:01:00Z'));
		expect(canSpend()).toBeNull();
		expect(briefsLeft('player-one', false, false)).toBe(5);
	});

	it('битий файл чи дивні числа в ньому не валять гру', () => {
		writeFileSync(join(dir, 'limits.json'), '{обрив');
		resetLimits(dir);
		expect(spentToday()).toBe(0);
		noteSpend(1);
		expect(JSON.parse(readFileSync(join(dir, 'limits.json'), 'utf8')).usd).toBe(1);
		writeFileSync(join(dir, 'limits.json'), JSON.stringify({ day: '2026-12-22', usd: 'багато', players: { 'player-one': null } }));
		resetLimits(dir);
		expect(spentToday()).toBe(0);
		expect(briefsLeft('player-one', false, false)).toBe(5);
	});
});
