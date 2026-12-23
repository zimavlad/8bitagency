import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Live } from './live.svelte';
import type { GameState, RunState } from './types';

const run = (o: Partial<RunState> = {}) =>
	({ id: 'r', brief: { custom: false }, phase: 'client_core', status: 'Клієнт дивиться', paused: false, verdicts: [], steps: [], log: [], speech: [], changed: [], rerolls: 2, editAvailable: false, ...o }) as unknown as RunState;
const verdict = { stage: 'core', lines: ['Ну, гарно.', 'Але телефон?'], demands: ['Телефон.'], verdict: 'rework' };
const judged = (o: Partial<RunState> = {}) =>
	run({ phase: 'client_decision_core', status: 'Хоче правок', verdicts: [verdict] as unknown as RunState['verdicts'], log: [{ seq: 1, who: 'client', text: 'Ну, гарно.' }, { seq: 2, who: 'system', text: 'правки', spoiler: true }] as unknown as RunState['log'], ...o });
const live = () => new Live({ game: { activeRun: null } as unknown as GameState, demo: true, imagesDemo: true, kb: { strategist: 0, copywriter: 0, designer: 0 } });

describe('Live: вердикт після реплік', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it('поки клієнт говорить, бічна панель не знає вердикту', () => {
		const l = live();
		l.receive(run());
		l.receive(judged());
		expect(l.talking).toBe(true);
		expect(l.view!.verdicts).toHaveLength(0);
		expect(l.view!.status).toBe('Клієнт дивиться');
		expect(l.view!.log).toHaveLength(0);
		vi.advanceTimersByTime(6000);
		expect(l.talking).toBe(false);
		expect(l.view!.verdicts).toHaveLength(1);
		l.close();
	});
	it('на паузі відлік стоїть', () => {
		const l = live();
		l.receive(run());
		l.receive(judged());
		l.receive(judged({ paused: true }));
		vi.advanceTimersByTime(20_000);
		expect(l.talking).toBe(true);
		l.receive(judged());
		vi.advanceTimersByTime(6000);
		expect(l.talking).toBe(false);
		l.close();
	});
	it('поки клієнт іде від дверей, відлік стоїть; не дійшов (вкладку сховали) — не чекаємо вічно', () => {
		const l = live();
		l.receive(run());
		l.arrived = false;
		l.receive(judged());
		vi.advanceTimersByTime(3000);
		l.arrived = true;
		vi.advanceTimersByTime(5400);
		expect(l.talking).toBe(true);
		vi.advanceTimersByTime(600);
		expect(l.talking).toBe(false);
		l.close();

		const lost = live();
		lost.receive(run());
		lost.arrived = false;
		lost.receive(judged());
		vi.advanceTimersByTime(12_000);
		expect(lost.talking).toBe(false);
		lost.close();
	});
	it('після перезавантаження сторінки вердикт видно одразу', () => {
		const l = live();
		l.receive(judged());
		expect(l.talking).toBe(false);
		expect(l.fresh).toBe(false);
		l.close();
	});
	it('той самий вердикт удруге не проговорюється', () => {
		const l = live();
		l.receive(run());
		l.receive(judged());
		vi.advanceTimersByTime(6000);
		l.receive(run());
		l.receive(judged());
		expect(l.talking).toBe(false);
		l.close();
	});
	it('відправлене рішення знову видно, коли бриф пішов далі й повернувся', () => {
		const l = live();
		l.receive(run({ phase: 'stuck' }));
		l.sent = Live.key(l.run);
		l.receive(run({ phase: 'naming' }));
		expect(l.sent).toBeNull();
		l.close();
	});
});
