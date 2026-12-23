import { describe, expect, it } from 'vitest';
import { IMAGE_H, IMAGE_W, caseCaption, drawCase, fileName, wrap, type CaseImage, type Ctx } from './board-image';
import { GAME_ADDRESS, GAME_SLOGAN, IDEA_STATE_NAME, type CoreCard } from './types';

const logo = { palette: { a: '#27313f', b: '#e0a83a', bg: '#cfe3dc' }, shapes: [{ type: 'rect' as const, x: 20, y: 20, w: 60, h: 60, fill: 'a' as const }] };
const card = (name: string): CoreCard => ({ positioning: 'Повертає валізу в дорогу.', idea: 'Бортовий журнал валізи', how: 'Книжечка з усіма поїздками', name, slogan: 'Памʼятає всі дороги', logo });
const image = (o: Partial<CaseImage> = {}): CaseImage => ({
	first: card('Ще Поїде'), final: { ...card('Степан Плюс'), how: 'Книжечка з телефоном' },
	killer: 'Прибрати журнал.', ideaState: 'crippled', client: 'Степан', ...o
});

/** Полотно, яке лише запамʼятовує: ширина літери — пів кегля. */
function fake() {
	const texts: { t: string; x: number; y: number; w: number; size: number }[] = [];
	const rects: number[][] = [];
	let dx = 0, dy = 0;
	const size = () => Number(/(\d+)px/.exec(ctx.font)![1]);
	const ctx = {
		font: '10px x', fillStyle: '', strokeStyle: '', lineWidth: 1, textAlign: 'left', textBaseline: 'top',
		measureText: (t: string) => ({ width: t.length * size() * 0.5 }),
		fillText: (t: string, x: number, y: number) => {
			const w = t.length * size() * 0.5;
			texts.push({ t, x: x + dx - (ctx.textAlign === 'center' ? w / 2 : ctx.textAlign === 'right' ? w : 0), y: y + dy, w, size: size() });
		},
		fillRect: (...r: number[]) => rects.push(r),
		strokeRect: () => {},
		save: () => {},
		restore: () => { dx = dy = 0; },
		translate: (x: number, y: number) => { dx = x; dy = y; },
		rotate: () => {}
	};
	return { ctx: ctx as unknown as Ctx, texts, rects, all: () => texts.map((x) => x.t).join(' ') };
}
const draw = (o: CaseImage) => {
	const f = fake();
	drawCase(f.ctx, o);
	return f;
};

describe('wrap', () => {
	const m = (t: string) => t.length;
	it('переносить по словах і нічого не губить', () => {
		const rows = wrap(m, 'раз два  три чотири', 8);
		expect(rows).toEqual(['раз два', 'три', 'чотири']);
	});
	it('ріже слово, довше за рядок', () => {
		const rows = wrap(m, 'а перепідпорядкування', 6);
		expect(rows.every((r) => r.length <= 6)).toBe(true);
		expect(rows.join('')).toBe('аперепідпорядкування');
	});
	it('порожній текст — жодного рядка', () => expect(wrap(m, '  ', 5)).toEqual([]));
});

describe('fileName', () => {
	it('без знаків, які не любить диск', () => expect(fileName('Ще Поїде: №1/2?')).toBe('8bitagency-ще-поїде-1-2.png'));
	it('порожня назва', () => expect(fileName(' «» ')).toBe('8bitagency-case.png'));
});

describe('drawCase', () => {
	it('обидві версії, репліка клієнта, стан ідеї, гасло й адреса гри', () => {
		const t = draw(image()).all();
		for (const s of ['Принесли', 'Затвердили', 'Ще Поїде', 'Степан Плюс', 'Прибрати', IDEA_STATE_NAME.crippled, GAME_SLOGAN, GAME_ADDRESS, 'Клієнт: Степан']) expect(t).toContain(s);
	});
	it('ідея вціліла — підпис про це, а не гасло про вбиту ідею', () => {
		const t = draw(image({ ideaState: 'alive', killer: undefined })).all();
		expect(t).toContain(caseCaption('alive'));
		expect(t).not.toContain(GAME_SLOGAN);
		for (const s of ['crippled', 'dead', undefined] as const) expect(caseCaption(s)).toBe(GAME_SLOGAN);
	});
	it('свій бриф: клієнт — сам гравець, штампа й імені нема', () => {
		const t = draw(image({ custom: true })).all();
		expect(t).toContain('Перша версія');
		expect(t).not.toContain('Прибрати');
		expect(t).not.toContain('Клієнт');
	});
	it('старий кейс без першої версії — одна картка', () => {
		const t = draw(image({ first: undefined })).all();
		expect(t).toContain('Степан Плюс');
		expect(t).not.toContain('Принесли');
	});
	it('довгі тексти зменшуються, але лишаються цілими і в межах картинки', () => {
		const idea = Array.from({ length: 45 }, (_, i) => `слово${i}`).join(' ');
		const f = draw(image({ first: { ...card('Ще Поїде'), idea } }));
		expect(f.all()).toContain('слово44');
		for (const r of f.texts) {
			expect(r.x).toBeGreaterThanOrEqual(0);
			expect(r.x + r.w).toBeLessThanOrEqual(IMAGE_W);
			expect(r.y + r.size).toBeLessThanOrEqual(IMAGE_H);
		}
	});
});
