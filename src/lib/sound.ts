/**
 * Звук гри: усе синтезується в браузері через WebAudio — без файлів і без мережі.
 * Музика — одна тиха лоу-фай петля: рахуємо її раз у буфер (OfflineAudioContext) і крутимо без шва,
 * тож вона не залежить від таймерів і не збивається, коли вкладка зайнята.
 * До першого жесту гравця модуль мовчить: браузери інакше не дозволяють.
 */

export type Sfx = 'key' | 'door' | 'coffee' | 'stamp' | 'cash' | 'client' | 'click' | 'meow';
export interface SoundSettings { music: number; sfx: number }

const STORE = 'agency.sound';
const DEFAULTS: SoundSettings = { music: 0.35, sfx: 0.6 };
/** Повзунки на 100% — усе ще фон: разом музика й найгучніший ефект не доходять до межі, де звук тріщить. */
const MUSIC_MAX = 0.5, SFX_MAX = 0.7;
/** Стала часу для плавної зміни гучності: без неї кожна зміна клацає. */
const GLIDE = 0.06;

type Ctx = BaseAudioContext;

/* ─────────── інструменти ─────────── */

/** Однаковий шум щоразу: петля й перевірки рівнів не «плавають» від запуску до запуску. */
function noise(c: Ctx, sec: number, seed = 1): AudioBuffer {
	const b = c.createBuffer(1, Math.max(1, Math.ceil(sec * c.sampleRate)), c.sampleRate);
	const d = b.getChannelData(0);
	let s = seed * 7919 + 1;
	for (let i = 0; i < d.length; i++) {
		s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
		d[i] = s / 0x3fffffff - 1;
	}
	return b;
}
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Обвідна з плавним початком і кінцем: значення стартує й закінчується нулем — жодних клацань. */
function env(c: Ctx, out: AudioNode, t: number, len: number, peak: number, attack: number, release: number, hold = 1): GainNode {
	const g = c.createGain();
	const top = t + attack, end = Math.max(top, t + len);
	g.gain.setValueAtTime(0, t);
	g.gain.linearRampToValueAtTime(peak, top);
	g.gain.linearRampToValueAtTime(peak * hold, end);
	g.gain.linearRampToValueAtTime(0, end + release);
	g.connect(out);
	return g;
}
function filter(c: Ctx, out: AudioNode, type: BiquadFilterType, f: number, q = 0.7): BiquadFilterNode {
	const n = c.createBiquadFilter();
	n.type = type;
	n.frequency.value = f;
	n.Q.value = q;
	n.connect(out);
	return n;
}
interface Note { f: number; t: number; len: number; g: number; type?: OscillatorType; lp?: number; a?: number; r?: number; hold?: number; detune?: number; to?: number }
function note(c: Ctx, out: AudioNode, n: Note) {
	const r = n.r ?? 0.08;
	const e = env(c, n.lp ? filter(c, out, 'lowpass', n.lp) : out, n.t, n.len, n.g, n.a ?? 0.008, r, n.hold ?? 0.6);
	const o = c.createOscillator();
	o.type = n.type ?? 'triangle';
	o.frequency.setValueAtTime(n.f, n.t);
	if (n.to) o.frequency.exponentialRampToValueAtTime(n.to, n.t + n.len);
	if (n.detune) o.detune.value = n.detune;
	o.connect(e);
	o.start(n.t);
	o.stop(n.t + Math.max(n.len, n.a ?? 0.008) + r + 0.02);
}
function hiss(c: Ctx, out: AudioNode, t: number, len: number, g: number, type: BiquadFilterType, f: number, q = 0.7, seed = 1, a = 0.002, r = 0.02) {
	const s = c.createBufferSource();
	s.buffer = noise(c, len + r + 0.02, seed);
	s.connect(filter(c, env(c, out, t, len, g, a, r, 0.25), type, f, q));
	s.start(t);
}

/* ─────────── музика ─────────── */

export const LOOP_BPM = 74;
export const LOOP_BARS = 16;
const BEAT = 60 / LOOP_BPM;
export const LOOP_SEC = LOOP_BARS * 4 * BEAT;
/** Лоу-фай: верх усе одно зрізаний, а буфер удвічі легший. */
const LOOP_RATE = 32000;

/** Такт: один або два акорди (бас і голоси, midi). */
type Chord = [bass: number, ...voices: number[]];
const F: Chord = [41, 57, 60, 64], EmA: [Chord, Chord] = [[40, 55, 58, 62], [45, 55, 61, 64]], Dm: Chord = [38, 53, 57, 60, 64];
const GmC: [Chord, Chord] = [[43, 53, 58, 62], [36, 52, 58, 62]], Bb: Chord = [46, 57, 62, 65], Am: Chord = [45, 55, 60, 64], Gm: Chord = [43, 53, 57, 58, 62];
const CHORDS: [Chord, Chord?][] = [
	[F], EmA, [Dm], GmC,
	[F], EmA, [Dm], GmC,
	[Bb], [Am], [Gm], [[36, 53, 58, 62], [36, 52, 58, 62]],
	[F], EmA, [Dm], GmC
];
/** Мелодія рідка, щоб не набридала за годину: [такт, вісімка, нота, довжина у вісімках]. */
const LEAD: [number, number, number, number][] = [
	[0, 0, 69, 2], [0, 3, 72, 1], [0, 4, 74, 3], [1, 1, 76, 2], [1, 4, 73, 3], [2, 0, 77, 3], [2, 4, 76, 1], [2, 5, 74, 2],
	[4, 0, 69, 2], [4, 3, 72, 1], [4, 4, 77, 3], [5, 0, 76, 2], [5, 3, 74, 1], [5, 4, 73, 3], [6, 0, 74, 4], [7, 2, 65, 1], [7, 3, 67, 1], [7, 4, 70, 3],
	[8, 2, 74, 1], [8, 3, 77, 2], [8, 6, 74, 1], [9, 0, 72, 3], [9, 4, 76, 2], [10, 2, 70, 1], [10, 3, 74, 2], [10, 6, 69, 1], [11, 0, 67, 4],
	[13, 1, 76, 2], [13, 4, 73, 3], [14, 0, 74, 2], [14, 3, 69, 1], [14, 4, 65, 3], [15, 5, 64, 1], [15, 6, 67, 1]
];

/** Один такт петлі (0…15) від моменту t0 у вузол out. */
export function scoreBar(c: Ctx, out: AudioNode, bar: number, t0: number) {
	/** Свінг: кожна друга вісімка трохи запізнюється. */
	const at = (eighth: number) => t0 + (eighth / 2 + (Math.floor(eighth) % 2 ? 0.08 : 0)) * BEAT;
	const warm = filter(c, out, 'lowpass', 2600, 0.5);
	const kit = c.createGain();
	kit.gain.value = 0.8;
	kit.connect(warm);
	// відлуння мелодії: пів такту пізніше, тихо
	const lead = c.createGain(), echo = c.createDelay(2), back = c.createGain();
	lead.connect(warm);
	echo.delayTime.value = BEAT * 1.5;
	back.gain.value = 0.28;
	lead.connect(echo).connect(back).connect(warm);

	const b = bar, [x, y] = CHORDS[bar];
	const parts: [Chord, number, number][] = y ? [[x, 0, 4], [y, 4, 4]] : [[x, 0, 8]];
	for (const [ch, from, len] of parts) {
		const [bass, ...voices] = ch;
		// електропіано: мʼякий акорд на першу долю й тихіший відгук
		for (const [e, l, g] of (len === 8 ? [[0, 5, 0.075], [5, 2.5, 0.045]] : [[from, 3, 0.07]]) as [number, number, number][])
			voices.forEach((v, i) => {
				const t = at(e) + i * 0.012;
				note(c, warm, { f: hz(v), t, len: l * BEAT * 0.5, g, type: 'triangle', lp: 1100, a: 0.02, r: 0.35, hold: 0.45, detune: i % 2 ? 5 : -5 });
			});
		const low = (e: number, l: number, m: number, g = 0.2) => note(c, warm, { f: hz(m), t: at(e), len: l * BEAT * 0.5, g, type: 'triangle', lp: 420, a: 0.015, r: 0.09, hold: 0.7 });
		low(from, len === 8 ? 3 : 2.6, bass);
		if (len === 8) { low(3.5, 0.4, bass + 12, 0.1); low(5, 2, bass + 7, 0.14); }
	}
	// барабани мовчать у першому такті третьої частини — петля дихає
	const quiet = b === 8 || b === 15;
	for (const [e, g] of (quiet ? [[0, 0.3]] : [[0, 0.34], [5, 0.22]]) as [number, number][]) note(c, kit, { f: 105, to: 44, t: at(e), len: 0.13, g, type: 'sine', a: 0.004, r: 0.08, hold: 0.4 });
	if (!quiet) for (const e of [2, 6]) hiss(c, kit, at(e), 0.09, 0.1, 'bandpass', 1500, 0.6, b * 8 + e + 1, 0.003, 0.08);
	for (let e = 0; e < 8; e++) if (!(quiet && e > 3)) hiss(c, kit, at(e), 0.018, e % 2 ? 0.035 : 0.022, 'highpass', 5200, 0.5, b * 8 + e + 40, 0.002, 0.025);
	for (const [when, e, m, l] of LEAD) {
		if (when !== bar) continue;
		const t = at(e), len = l * BEAT * 0.5 * 0.9;
		// квадрат через фільтр — «чіп», трикутник під ним — щоб не різало
		note(c, lead, { f: hz(m), t, len, g: 0.028, type: 'square', lp: 1500, a: 0.012, r: 0.12, hold: 0.5 });
		note(c, lead, { f: hz(m), t, len, g: 0.075, type: 'triangle', a: 0.012, r: 0.14, hold: 0.5 });
	}
}

/** Скільки після такту ще тягнуться хвости нот і відлуння. */
const TAIL_SEC = 3;

/**
 * Буфер однієї петлі без шва: кожен такт рахуємо окремо разом із хвостом і складаємо по колу —
 * хвіст останнього такту лягає на початок першого, тож кінець буфера переходить у початок без зрізу.
 * Потактово, бо одна партитура на всю хвилину рахується в десятки разів довше.
 */
export async function renderLoop(rate = LOOP_RATE): Promise<AudioBuffer> {
	const n = Math.round(LOOP_SEC * rate);
	const mix = new Float32Array(n);
	let last: OfflineAudioContext | null = null;
	for (let bar = 0; bar < LOOP_BARS; bar++) {
		const off = (last = new OfflineAudioContext(1, Math.ceil((4 * BEAT + TAIL_SEC) * rate), rate));
		const bus = off.createGain();
		bus.gain.value = 1.5;
		bus.connect(off.destination);
		scoreBar(off, bus, bar, 0);
		const part = (await off.startRendering()).getChannelData(0);
		const from = Math.round(bar * 4 * BEAT * rate);
		for (let i = 0; i < part.length; i++) mix[(from + i) % n] += part[i];
	}
	const buf = last!.createBuffer(1, n, rate);
	buf.getChannelData(0).set(mix);
	return buf;
}

/* ─────────── ефекти ─────────── */

const cents = (r: number, spread: number) => 2 ** (((r - 0.5) * spread) / 1200);

/** Скласти ефект у вузол out від моменту t; r — випадковість 0..1, щоб клавіші не звучали кулеметом. */
export function scoreSfx(name: Sfx, c: Ctx, out: AudioNode, t: number, r = 0.5) {
	const seed = 1 + Math.floor(r * 97);
	if (name === 'key') {
		const k = cents(r, 500);
		hiss(c, out, t, 0.012, 0.16 + r * 0.06, 'bandpass', 1900 * k, 1.1, seed, 0.002, 0.018);
		note(c, out, { f: 210 * k, to: 130 * k, t, len: 0.02, g: 0.07, type: 'sine', a: 0.003, r: 0.02 });
	} else if (name === 'click') {
		note(c, out, { f: 660, to: 520, t, len: 0.03, g: 0.2, type: 'triangle', a: 0.003, r: 0.04 });
	} else if (name === 'door') {
		// клямка, полотно зрушило, глухо стало на місце
		hiss(c, out, t, 0.014, 0.22, 'bandpass', 2300, 1.4, seed, 0.002, 0.02);
		hiss(c, out, t + 0.07, 0.014, 0.14, 'bandpass', 1500, 1.4, seed + 1, 0.002, 0.02);
		hiss(c, out, t + 0.1, 0.26, 0.1, 'lowpass', 520, 0.8, seed + 2, 0.12, 0.12);
		note(c, out, { f: 118, to: 62, t: t + 0.42, len: 0.1, g: 0.4, type: 'sine', a: 0.005, r: 0.12, hold: 0.3 });
		hiss(c, out, t + 0.42, 0.04, 0.16, 'lowpass', 700, 0.7, seed + 3, 0.004, 0.07);
	} else if (name === 'coffee') {
		// струмінь і бульбашки в колбі
		hiss(c, out, t, 1.5, 0.15, 'bandpass', 1250, 0.9, seed, 0.25, 0.4);
		for (let i = 0; i < 11; i++) {
			const u = ((i * 0.618 + r) % 1) * 0.09;
			note(c, out, { f: 260 + ((i * 97) % 190), to: 430 + ((i * 131) % 260), t: t + 0.18 + i * 0.12 + u, len: 0.045, g: 0.16, type: 'sine', a: 0.008, r: 0.04 });
		}
	} else if (name === 'stamp') {
		note(c, out, { f: 150, to: 48, t, len: 0.12, g: 0.62, type: 'sine', a: 0.003, r: 0.12, hold: 0.35 });
		hiss(c, out, t, 0.05, 0.36, 'lowpass', 1100, 0.7, seed, 0.002, 0.07);
		hiss(c, out, t + 0.16, 0.05, 0.07, 'bandpass', 2600, 0.8, seed + 5, 0.01, 0.06);
	} else if (name === 'cash') {
		[79, 84, 88, 91].forEach((m, i) => {
			const last = i === 3;
			note(c, out, { f: hz(m), t: t + i * 0.075, len: last ? 0.22 : 0.06, g: 0.2, type: 'triangle', a: 0.004, r: last ? 0.4 : 0.09, hold: 0.4 });
			note(c, out, { f: hz(m), t: t + i * 0.075, len: last ? 0.12 : 0.05, g: 0.03, type: 'square', lp: 3200, a: 0.004, r: last ? 0.25 : 0.06, hold: 0.3 });
		});
		hiss(c, out, t + 0.2, 0.03, 0.06, 'highpass', 4800, 0.6, seed, 0.004, 0.09);
	} else if (name === 'client') {
		// поважна хода: чотири низькі ноти, остання тягнеться
		([[48, 0, 0.13], [48, 0.2, 0.13], [51, 0.4, 0.13], [47, 0.6, 0.42]] as const).forEach(([m, d, l]) => {
			note(c, out, { f: hz(m), t: t + d, len: l, g: 0.1, type: 'square', lp: 850, a: 0.01, r: 0.12, hold: 0.7 });
			note(c, out, { f: hz(m - 12), t: t + d, len: l, g: 0.26, type: 'triangle', a: 0.01, r: 0.12, hold: 0.7 });
		});
	} else if (name === 'meow') {
		// «мʼяу»: пила крізь два рухомі резонанси — губи відкрились і закрились
		const k = cents(r, 300), len = 0.46;
		const e = env(c, out, t, len * 0.55, 0.8, 0.06, len * 0.45, 0.8);
		const mouth = c.createGain();
		for (const [f1, f2, f3, q, g] of [[620, 1250, 560, 4, 1], [1500, 2500, 1300, 6, 0.55]] as const) {
			const b = c.createBiquadFilter(), lvl = c.createGain();
			b.type = 'bandpass';
			b.Q.value = q;
			b.frequency.setValueAtTime(f1, t);
			b.frequency.linearRampToValueAtTime(f2, t + len * 0.35);
			b.frequency.linearRampToValueAtTime(f3, t + len);
			lvl.gain.value = g;
			mouth.connect(b).connect(lvl).connect(e);
		}
		const o = c.createOscillator();
		o.type = 'sawtooth';
		o.frequency.setValueAtTime(560 * k, t);
		o.frequency.linearRampToValueAtTime(790 * k, t + len * 0.3);
		o.frequency.linearRampToValueAtTime(610 * k, t + len * 0.75);
		o.frequency.linearRampToValueAtTime(470 * k, t + len);
		o.connect(mouth);
		o.start(t);
		o.stop(t + len + 0.05);
	}
}

/* ─────────── програвач ─────────── */

const clamp01 = (n: unknown, d: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : d);
/** Слух логарифмічний: рівний хід повзунка — рівна на слух зміна. */
const curve = (v: number) => v ** 1.2;

function load(): SoundSettings {
	try {
		const j = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<SoundSettings>;
		return { music: clamp01(j.music, DEFAULTS.music), sfx: clamp01(j.sfx, DEFAULTS.sfx) };
	} catch {
		return { ...DEFAULTS };
	}
}

let state: SoundSettings | null = null;
let ctx: AudioContext | null = null;
let musicBus: GainNode | null = null;
let sfxBus: GainNode | null = null;
let loop: AudioBufferSourceNode | null = null;
let loading = false;
let hushed = false;
let previewing: ReturnType<typeof setTimeout> | null = null;
let typeTimer: ReturnType<typeof setTimeout> | null = null;
let isTyping = false;

const get = () => (state ??= load());
const hidden = () => typeof document !== 'undefined' && document.hidden;

function glide(g: GainNode | null, v: number, tau = GLIDE) {
	if (!ctx || !g) return;
	g.gain.cancelScheduledValues(ctx.currentTime);
	g.gain.setTargetAtTime(v, ctx.currentTime, tau);
}
function level() {
	const on = !hushed || !!previewing;
	glide(musicBus, on ? curve(get().music) * MUSIC_MAX : 0, hushed ? 0.18 : GLIDE);
	glide(sfxBus, curve(get().sfx) * SFX_MAX);
	if (on && get().music > 0) void startLoop();
}
async function startLoop() {
	if (!ctx || loop || loading) return;
	loading = true;
	const mine = ctx;
	try {
		const buf = await renderLoop();
		if (ctx !== mine || !musicBus) return;
		loop = mine.createBufferSource();
		loop.buffer = buf;
		loop.loop = true;
		// перші секунди наростає, а не вмикається
		const fade = mine.createGain();
		fade.gain.setValueAtTime(0, mine.currentTime);
		fade.gain.linearRampToValueAtTime(1, mine.currentTime + 1.5);
		loop.connect(fade).connect(musicBus);
		loop.start();
	} catch {
		/* без музики гра працює так само */
	} finally {
		loading = false;
	}
}
const wake = () => {
	if (!ctx || ctx.state === 'closed') return;
	if (hidden()) void ctx.suspend().catch(() => {});
	else if (ctx.state !== 'running') void ctx.resume().catch(() => {});
};

/** Клавіатура: кілька швидких ударів, пауза подумати — і знову. */
function tick() {
	typeTimer = null;
	if (!isTyping) return;
	sound.play('key');
	const r = Math.random();
	typeTimer = setTimeout(tick, r < 0.12 ? 500 + r * 6000 : 80 + r * 130);
}

export const sound = {
	get unlocked(): boolean {
		return !!ctx;
	},
	settings(): SoundSettings {
		return { ...get() };
	},
	/** Діє одразу й запамʼятовується в браузері. */
	set(p: Partial<SoundSettings>): void {
		const s = get();
		state = { music: clamp01(p.music, s.music), sfx: clamp01(p.sfx, s.sfx) };
		try {
			localStorage.setItem(STORE, JSON.stringify(state));
		} catch {
			/* приватний режим: діятиме до перезавантаження */
		}
		level();
	},
	/** Викликати всередині жесту гравця. Повторні виклики безпечні. */
	unlock(): void {
		if (ctx) return wake();
		const AC = typeof window === 'undefined' ? undefined : (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
		if (!AC) return;
		try {
			ctx = new AC();
		} catch {
			return;
		}
		musicBus = ctx.createGain();
		sfxBus = ctx.createGain();
		musicBus.gain.value = sfxBus.gain.value = 0;
		musicBus.connect(ctx.destination);
		sfxBus.connect(ctx.destination);
		document.addEventListener('visibilitychange', wake);
		// iOS глушить звук після дзвінка чи блокування екрана: наступний дотик повертає його
		window.addEventListener('pointerdown', wake);
		wake();
		level();
	},
	play(name: Sfx): void {
		if (!ctx || !sfxBus || get().sfx <= 0 || hidden() || ctx.state !== 'running') {
			// контекст саме прокидається від цього ж жесту — ефект усе одно прозвучить, коли він піде
			if (!(ctx && sfxBus && ctx.state === 'suspended' && get().sfx > 0 && !hidden())) return;
			if (name === 'key') return;
		}
		scoreSfx(name, ctx, sfxBus, ctx.currentTime + 0.01, Math.random());
	},
	/** Тихі клавіші, поки хтось працює. */
	typing(on: boolean): void {
		if (on === isTyping) return;
		isTyping = on;
		if (typeTimer) clearTimeout(typeTimer);
		typeTimer = null;
		if (on && typeof window !== 'undefined') typeTimer = setTimeout(tick, 200);
	},
	/** Музика стихає (пауза, повітряна тривога) і повертається. */
	hush(on: boolean): void {
		if (hushed === on) return;
		hushed = on;
		level();
	},
	/** Повзунок у меню паузи: музику на кілька секунд чути, хоч гра й мовчить. */
	preview(): void {
		if (previewing) clearTimeout(previewing);
		previewing = setTimeout(() => {
			previewing = null;
			level();
		}, 2500);
		level();
	},
	dispose(): void {
		sound.typing(false);
		if (previewing) clearTimeout(previewing);
		previewing = null;
		if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', wake);
		if (typeof window !== 'undefined') window.removeEventListener('pointerdown', wake);
		const c = ctx;
		glide(musicBus, 0, 0.02);
		glide(sfxBus, 0, 0.02);
		ctx = musicBus = sfxBus = loop = null;
		hushed = false;
		// дати гучності дійти до нуля: інакше закриття клацає
		if (c) setTimeout(() => void c.close().catch(() => {}), 150);
	}
};
