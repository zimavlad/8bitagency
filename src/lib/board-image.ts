import { logoPixels } from './pixels';
import { bare } from './quote';
import { GAME_ADDRESS, GAME_SLOGAN, IDEA_STATE_NAME, type CaseData, type CoreCard, type IdeaState, type LogoSpec } from './types';

/**
 * Кейс картинкою, щоб надіслати друзям: «Принесли / Затвердили» і репліка клієнта між ними.
 * Малюємо самі на canvas у браузері: без сервера, без мережі, шрифти й кольори гри.
 */
export interface CaseImage {
	first?: CoreCard;
	final: CaseData;
	killer?: string;
	ideaState?: IdeaState;
	client: string;
	custom?: boolean;
}

export const IMAGE_W = 1200;
export const IMAGE_H = 800;

/** Лише те з CanvasRenderingContext2D, чим малюємо: тест підставляє свій. */
export type Ctx = Pick<
	CanvasRenderingContext2D,
	'fillStyle' | 'strokeStyle' | 'lineWidth' | 'font' | 'textAlign' | 'textBaseline' | 'fillRect' | 'strokeRect' | 'fillText' | 'measureText' | 'save' | 'restore' | 'translate' | 'rotate'
>;

const PIXEL = "'Tiny5', sans-serif";
const TEXT = "'Onest', sans-serif";
const TITLE = "'Press Start 2P', 'Tiny5', monospace";
const C = { bg: '#16181d', edge: '#0c0d10', line: '#8b93a3', gold: '#f2b544', text: '#eceae6', faint: '#b4b2ad', paper: '#f8ecd2', ink: '#3a2414', soft: '#6d5236', red: '#ef6f5c', ok: '#7cc65c', bad: '#e5674f' };

/** Рядки не ширші за width; слово, довше за рядок, ріжемо по літерах. */
export function wrap(measure: (t: string) => number, text: string, width: number): string[] {
	const out: string[] = [];
	let cur = '';
	for (let word of text.trim().split(/\s+/).filter(Boolean)) {
		const next = cur ? `${cur} ${word}` : word;
		if (measure(next) <= width) {
			cur = next;
			continue;
		}
		if (cur) out.push(cur);
		while (word.length > 1 && measure(word) > width) {
			let n = word.length - 1;
			while (n > 1 && measure(word.slice(0, n)) > width) n--;
			out.push(word.slice(0, n));
			word = word.slice(n);
		}
		cur = word;
	}
	if (cur) out.push(cur);
	return out;
}

/** Назва файлу: без знаків, які не любить диск; порожня назва не лишає «8bitagency-.png». */
export function fileName(name: string): string {
	const n = name.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40);
	return `8bitagency-${n || 'case'}.png`;
}

interface Line {
	text: string;
	size: number;
	family: string;
	weight?: number;
	color: string;
	gap: number;
}

/** Блок тексту: кегль зменшуємо, поки все не вміститься у висоту; нічого не обрізаємо, доки є куди зменшувати. */
function layout(ctx: Ctx, items: Line[], width: number, height: number) {
	for (let k = 1; ; k -= 0.05) {
		let y = 0;
		const rows: { text: string; font: string; color: string; y: number; end: number }[] = [];
		for (const it of items) {
			const size = Math.round(it.size * k);
			const font = `${it.weight ?? 400} ${size}px ${it.family}`;
			ctx.font = font;
			const lh = Math.round(size * 1.32);
			y += Math.round(it.gap * k);
			for (const text of wrap((t) => ctx.measureText(t).width, it.text, width)) {
				rows.push({ text, font, color: it.color, y, end: y + lh });
				y += lh;
			}
		}
		if (y <= height || k <= 0.5) return rows.filter((r) => r.end <= height);
	}
}

function frame(ctx: Ctx, x: number, y: number, w: number, h: number, fill: string, edge: string, hi: string) {
	// рамка гри: темний контур зі зрізаними кутами, світла смужка всередині
	ctx.fillStyle = edge;
	ctx.fillRect(x + 4, y, w - 8, h);
	ctx.fillRect(x, y + 4, w, h - 8);
	ctx.fillStyle = hi;
	ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
	ctx.fillStyle = fill;
	ctx.fillRect(x + 8, y + 8, w - 16, h - 16);
}

function drawLogo(ctx: Ctx, logo: LogoSpec, x: number, y: number, size: number) {
	const grid = 32;
	const px = logoPixels(logo, grid);
	if (!px) return false;
	const s = size / grid;
	ctx.fillStyle = C.edge;
	ctx.fillRect(x - 4, y - 4, size + 8, size + 8);
	for (let j = 0; j < grid; j++)
		for (let i = 0; i < grid; i++) {
			const o = (j * grid + i) * 4;
			if (!px[o + 3]) continue;
			ctx.fillStyle = `rgb(${px[o]},${px[o + 1]},${px[o + 2]})`;
			ctx.fillRect(x + i * s, y + j * s, s, s);
		}
	return true;
}

function drawCard(ctx: Ctx, title: string, c: CoreCard, x: number, y: number, w: number, h: number) {
	frame(ctx, x, y, w, h, C.paper, C.ink, '#d8c096');
	const pad = 28;
	ctx.textAlign = 'left';
	ctx.textBaseline = 'top';
	ctx.font = `400 26px ${PIXEL}`;
	ctx.fillStyle = C.soft;
	ctx.fillText(title, x + pad, y + 22);
	let top = y + 66;
	const logo = 128;
	const has = !!c.logo && drawLogo(ctx, c.logo, x + pad + 4, top + 4, logo);
	const left = x + pad + (has ? logo + 28 : 0);
	const head = layout(ctx, [
		{ text: c.name, size: 42, family: PIXEL, color: C.ink, gap: 0 },
		...(c.slogan ? [{ text: `«${bare(c.slogan)}»`, size: 22, family: TEXT, weight: 600, color: C.ink, gap: 4 }] : [])
	], x + w - pad - left, has ? logo + 12 : 180);
	const put = (rows: ReturnType<typeof layout>, px: number, py: number) => {
		for (const r of rows) {
			ctx.font = r.font;
			ctx.fillStyle = r.color;
			ctx.fillText(r.text, px, py + r.y);
		}
	};
	put(head, left, top);
	top += has ? logo + 28 : (head.at(-1)?.end ?? 0) + 16;
	const rest: Line[] = [
		{ text: c.idea, size: 23, family: TEXT, weight: 600, color: C.ink, gap: 0 },
		{ text: c.how, size: 19, family: TEXT, color: C.ink, gap: 12 },
		{ text: c.positioning, size: 18, family: TEXT, color: C.soft, gap: 14 }
	].filter((l) => l.text?.trim());
	put(layout(ctx, rest, w - pad * 2, y + h - 24 - top), x + pad, top);
}

function drawStamp(ctx: Ctx, text: string, cx: number, cy: number, w: number, maxH: number) {
	const rows = layout(ctx, [{ text: bare(text), size: 25, family: PIXEL, color: C.red, gap: 0 }], w - 36, maxH - 36);
	const h = (rows.at(-1)?.end ?? 0) + 30;
	ctx.save();
	ctx.translate(cx, cy);
	ctx.rotate(-0.07);
	ctx.strokeStyle = C.red;
	ctx.lineWidth = 5;
	ctx.strokeRect(-w / 2, -h / 2, w, h);
	ctx.lineWidth = 2;
	ctx.strokeRect(-w / 2 + 8, -h / 2 + 8, w - 16, h - 16);
	ctx.textAlign = 'center';
	ctx.fillStyle = C.red;
	for (const r of rows) {
		ctx.font = r.font;
		ctx.fillText(r.text, 0, -h / 2 + 14 + r.y);
	}
	ctx.restore();
	return h;
}

/** Гасло гри — про правки, що вбивають ідею; під ідеєю, яка вціліла, воно було б неправдою. */
export const caseCaption = (s?: IdeaState) => (s === 'alive' ? 'Ідея була геніальна. І пережила всі кола правок.' : GAME_SLOGAN);

export function drawCase(ctx: Ctx, o: CaseImage) {
	frame(ctx, 0, 0, IMAGE_W, IMAGE_H, C.bg, C.edge, C.line);
	ctx.textBaseline = 'top';
	ctx.textAlign = 'left';
	ctx.fillStyle = C.gold;
	ctx.font = `400 24px ${TITLE}`;
	ctx.fillText('8bitagency', 44, 42);
	if (!o.custom && o.client.trim()) {
		ctx.textAlign = 'right';
		ctx.fillStyle = C.faint;
		ctx.font = `400 26px ${PIXEL}`;
		ctx.fillText(`Клієнт: ${o.client.trim()}`, IMAGE_W - 44, 40);
	}
	const f = o.final;
	const final: CoreCard = { positioning: f.positioning, idea: f.idea ?? '', how: f.how ?? '', name: f.name, slogan: f.slogan, logo: f.logo };
	const y = 96, h = 560;
	const mid = !o.custom && !!o.first && !!(o.killer || o.ideaState);
	if (!o.first) drawCard(ctx, 'Кейс', final, 200, y, 800, h);
	else {
		const w = mid ? 440 : 544;
		drawCard(ctx, o.custom ? 'Перша версія' : 'Принесли', o.first, 40, y, w, h);
		drawCard(ctx, o.custom ? 'Фінал' : 'Затвердили', final, IMAGE_W - 40 - w, y, w, h);
	}
	if (mid) {
		const cx = IMAGE_W / 2;
		let cy = y + h / 2 - 30;
		if (o.killer) cy += drawStamp(ctx, o.killer, cx, cy, 208, 400) / 2 + 28;
		if (o.ideaState) {
			ctx.textAlign = 'center';
			for (const r of layout(ctx, [{ text: IDEA_STATE_NAME[o.ideaState], size: 26, family: PIXEL, color: o.ideaState === 'alive' ? C.ok : o.ideaState === 'crippled' ? C.gold : C.bad, gap: 0 }], 216, 110)) {
				ctx.font = r.font;
				ctx.fillStyle = r.color;
				ctx.fillText(r.text, cx, cy + r.y);
			}
		}
	}
	ctx.textAlign = 'center';
	ctx.fillStyle = C.text;
	ctx.font = `400 32px ${PIXEL}`;
	ctx.fillText(caseCaption(o.ideaState), IMAGE_W / 2, 684);
	ctx.fillStyle = C.gold;
	ctx.font = `400 26px ${PIXEL}`;
	ctx.fillText(GAME_ADDRESS, IMAGE_W / 2, 730);
}

export async function caseImage(o: CaseImage): Promise<Blob> {
	// Шрифти сторінки вже завантажені, але кирилиця окремого накреслення могла ще не знадобитись.
	const sample = 'Її абв ABC 123';
	await Promise.all([`26px ${PIXEL}`, `22px ${TEXT}`, `600 22px ${TEXT}`, `24px ${TITLE}`].map((f) => document.fonts.load(f, sample))).catch(() => {});
	const c = document.createElement('canvas');
	c.width = IMAGE_W;
	c.height = IMAGE_H;
	drawCase(c.getContext('2d')!, o);
	return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('canvas'))), 'image/png'));
}

/** Зберегти файл у гравця. false — браузер не дав намалювати. */
export async function saveCase(o: CaseImage): Promise<boolean> {
	try {
		const url = URL.createObjectURL(await caseImage(o));
		const a = document.createElement('a');
		a.href = url;
		a.download = fileName(o.final.name);
		a.click();
		setTimeout(() => URL.revokeObjectURL(url), 10_000);
		return true;
	} catch {
		return false;
	}
}
