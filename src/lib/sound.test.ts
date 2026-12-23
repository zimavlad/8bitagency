import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** WebAudio у node нема: підставний контекст рахує, що створили й запустили. Рівні й шов петлі перевірені в Chromium. */
class Param {
	value = 0;
	targets: number[] = [];
	setValueAtTime() { return this; }
	linearRampToValueAtTime() { return this; }
	exponentialRampToValueAtTime() { return this; }
	setTargetAtTime(v: number) { this.targets.push(v); return this; }
	cancelScheduledValues() { return this; }
}
let started = 0;
let ctxs: FakeCtx[] = [];
class FakeCtx {
	state = 'running';
	currentTime = 0;
	sampleRate = 8000;
	destination = {};
	gains: { gain: Param }[] = [];
	closed = false;
	constructor() { ctxs.push(this); }
	private node(extra: object = {}): any {
		const n: any = { gain: new Param(), frequency: new Param(), Q: new Param(), detune: new Param(), delayTime: new Param(), connect: (x: unknown) => x, start: () => started++, stop() {}, ...extra };
		return n;
	}
	createGain() { const g = this.node(); this.gains.push(g); return g; }
	createOscillator() { return this.node(); }
	createBiquadFilter() { return this.node(); }
	createDelay() { return this.node(); }
	createBufferSource() { return this.node(); }
	createBuffer(_c: number, n: number) { const d = new Float32Array(n); return { getChannelData: () => d }; }
	async resume() { this.state = 'running'; }
	async suspend() { this.state = 'suspended'; }
	async close() { this.closed = true; }
}

let store: Record<string, string>;
beforeEach(() => {
	vi.resetModules();
	started = 0;
	ctxs = [];
	store = {};
	vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } });
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});
/** Браузер без OfflineAudioContext: музика не рендериться, ефекти працюють. */
function browser() {
	const ev = { addEventListener() {}, removeEventListener() {} };
	vi.stubGlobal('document', { hidden: false, ...ev });
	vi.stubGlobal('window', { AudioContext: FakeCtx, ...ev });
}

describe('звук', () => {
	it('імпортується на сервері й без жесту мовчить', async () => {
		vi.unstubAllGlobals();
		const { sound } = await import('./sound');
		expect(sound.unlocked).toBe(false);
		expect(sound.settings()).toEqual({ music: 0.35, sfx: 0.6 });
		sound.unlock();
		sound.play('stamp');
		sound.typing(true);
		sound.typing(false);
		sound.hush(true);
		sound.dispose();
		expect(sound.unlocked).toBe(false);
	});

	it('до unlock play нічого не робить, після — грає; гучність 0 глушить', async () => {
		browser();
		const { sound } = await import('./sound');
		sound.play('door');
		expect(ctxs).toHaveLength(0);
		sound.unlock();
		sound.unlock();
		expect(ctxs).toHaveLength(1);
		sound.play('door');
		expect(started).toBeGreaterThan(0);
		started = 0;
		sound.set({ sfx: 0 });
		sound.play('door');
		expect(started).toBe(0);
		vi.stubGlobal('document', { hidden: true, addEventListener() {}, removeEventListener() {} });
		sound.set({ sfx: 1 });
		sound.play('door');
		expect(started).toBe(0);
	});

	it('налаштування зберігаються, межі 0..1, зіпсований запис — типові', async () => {
		const a = await import('./sound');
		a.sound.set({ music: 7 });
		a.sound.set({ sfx: -1 });
		expect(a.sound.settings()).toEqual({ music: 1, sfx: 0 });
		vi.resetModules();
		const b = await import('./sound');
		expect(b.sound.settings()).toEqual({ music: 1, sfx: 0 });
		vi.resetModules();
		store['agency.sound'] = '{"music":"гучно"';
		const c = await import('./sound');
		expect(c.sound.settings()).toEqual({ music: 0.35, sfx: 0.6 });
	});

	it('hush зводить музику до нуля й повертає, ефекти не чіпає; preview чути й на паузі', async () => {
		vi.useFakeTimers();
		browser();
		const { sound } = await import('./sound');
		sound.unlock();
		const [music, sfx] = ctxs[0].gains;
		const loud = music.gain.targets.at(-1)!;
		expect(loud).toBeGreaterThan(0);
		sound.hush(true);
		expect(music.gain.targets.at(-1)).toBe(0);
		expect(sfx.gain.targets.at(-1)).toBeGreaterThan(0);
		sound.preview();
		expect(music.gain.targets.at(-1)).toBeCloseTo(loud);
		vi.advanceTimersByTime(3000);
		expect(music.gain.targets.at(-1)).toBe(0);
		sound.hush(false);
		expect(music.gain.targets.at(-1)).toBeCloseTo(loud);
	});

	it('typing клацає, поки увімкнено, і спиняється', async () => {
		vi.useFakeTimers();
		browser();
		const { sound } = await import('./sound');
		sound.unlock();
		started = 0;
		sound.typing(true);
		vi.advanceTimersByTime(4000);
		expect(started).toBeGreaterThan(4);
		sound.typing(false);
		started = 0;
		vi.advanceTimersByTime(4000);
		expect(started).toBe(0);
	});

	it('мелодія й акорди вкладаються в петлю', async () => {
		const { LOOP_SEC, LOOP_BARS, scoreBar } = await import('./sound');
		expect(LOOP_SEC).toBeCloseTo((LOOP_BARS * 4 * 60) / 74);
		const c = new FakeCtx();
		for (let b = 0; b < LOOP_BARS; b++) {
			started = 0;
			scoreBar(c as unknown as BaseAudioContext, {} as AudioNode, b, 0);
			expect(started, `такт ${b}`).toBeGreaterThan(5);
		}
	});
});
