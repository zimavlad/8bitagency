import { appendFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Brief, Burnout, PlayerAct, Role, RunPhase, Staff, Vibe } from '$lib/types';
import { log } from '../log';
import type { EventPlan } from './events';

/**
 * Журнал брифу, що йде: <DATA_DIR>/journal/<гравець>/<бриф>.jsonl, рядок на подію, лише дописуємо.
 * Сценарій брифу детермінований, тож після перезапуску сервера той самий сценарій проходить по записаних
 * відповідях моделей і рішеннях гравця та стає рівно там, де був: за вже отримане вдруге не платимо.
 */

/** Піднімати, коли в сценарії міняється порядок чи назви викликів: старі журнали тоді повертають бриф у вхідні. */
export const JOURNAL_VERSION = 3;
/** Стільки днів чекаємо гравця, що пішов посеред брифу; далі бриф просто повернеться у вхідні. */
const KEEP_DAYS = 7;

/** З чим команда зайшла в бриф. */
export interface RunSeed {
	burnout: Burnout;
	morale: Burnout;
	hp: Burnout;
	staff: Record<Role, Staff>;
	clock: number;
	/** Тривога чи відключення світла за цей бриф: вирішено на старті, тож відновлений бриф повторює те саме. */
	plan: EventPlan | null;
	generator: boolean;
}

export interface CallEntry {
	k: 'call';
	/** Місце в сценарії + номер звернення: однаковий до й після перезапуску. */
	key: string;
	t: string;
	model: string;
	prompt: string;
	text: string;
	stop: string | null;
	ms: number;
	/** Разом із невдалими спробами цього ж кроку: за них теж заплачено. */
	usd: number;
	calls: number;
	/** Крок, без якого бриф обходиться, не вдався: далі пішли без нього. */
	error?: string;
}
export interface ImageEntry {
	k: 'image';
	key: string;
	t: string;
	prompt: string;
	file?: string;
	error?: string;
	ms: number;
	usd: number;
}
export interface SnapEntry {
	k: 'snap';
	key: string;
	vibe: Vibe;
	energy: number;
}
export type KeyedEntry = CallEntry | ImageEntry | SnapEntry;
/** Рішення, які рухають сценарій. Пауза, «Спробувати ще раз» і «Кинути» його не рухають, тож у журнал не йдуть. */
export type Turn = Exclude<PlayerAct, { action: 'pause' | 'again' | 'drop' }>;
export type RunEntry =
	| KeyedEntry
	| { k: 'decide'; phase: RunPhase; d: Turn }
	| { k: 'adjust'; stress: Partial<Record<Role, number>>; morale: Partial<Record<Role, number>> }
	/** Крок (його ключ) не вдався і чекав гравця. Поки він не вдасться, кинути бриф — не провина гравця, і після перезапуску теж. */
	| { k: 'halt'; step: string }
	/** Посеред брифу купили генератор. */
	| { k: 'power' };
export type StartEntry = { k: 'start'; v: number; id: string; at: string; brief: Brief; seed: RunSeed };

const root = (dataDir: string) => join(dataDir, 'journal');
export const journalPath = (dataDir: string, player: string, runId: string) => join(root(dataDir), player, `${runId}.jsonl`);

export function appendJournal(path: string, e: StartEntry | RunEntry) {
	try {
		mkdirSync(dirname(path), { recursive: true });
		appendFileSync(path, JSON.stringify(e) + '\n');
	} catch (err) {
		// Диск підвів: бриф грається далі, але перезапуску вже не переживе.
		log('error', 'journal_write_failed', { msg: String(err).slice(0, 200) });
	}
}

/** null — журналу нема, він битий або від іншої версії сценарію. */
export function readJournal(path: string): { start: StartEntry; entries: RunEntry[] } | null {
	try {
		const raw = readFileSync(path, 'utf8');
		const lines = raw.split('\n').filter(Boolean);
		const all: (StartEntry | RunEntry)[] = [];
		for (const [i, line] of lines.entries())
			try {
				all.push(JSON.parse(line));
			} catch (e) {
				// Сервер упав, не дописавши останній рядок; битий рядок посередині — уже не наш журнал.
				if (i < lines.length - 1) throw e;
			}
		const [start, ...entries] = all;
		if (start?.k !== 'start' || start.v !== JOURNAL_VERSION || !start.brief || !start.seed) return null;
		// Недописаний хвіст прибираємо: інакше наступний запис приклеївся б до нього.
		const whole = all.map((e) => JSON.stringify(e) + '\n').join('');
		if (whole !== raw) {
			writeFileSync(`${path}.tmp`, whole);
			renameSync(`${path}.tmp`, path);
		}
		// На деплої старий і новий сервер хвилину живуть разом і можуть записати відповідь на той самий крок обидва: чинна остання.
		const at = new Map<string, number>();
		const unique: RunEntry[] = [];
		for (const e of entries as RunEntry[]) {
			const twin = 'key' in e ? at.get(e.key) : undefined;
			if (twin !== undefined) unique[twin] = e;
			else {
				if ('key' in e) at.set(e.key, unique.length);
				unique.push(e);
			}
		}
		return { start, entries: unique };
	} catch (e) {
		if ((e as { code?: string }).code !== 'ENOENT') log('error', 'journal_unreadable', { msg: String(e).slice(0, 200) });
		return null;
	}
}

/** Прибрати журнали гравця, крім брифу, що йде. */
export function clearJournals(dataDir: string, player: string, keep?: string | null) {
	const dir = join(root(dataDir), player);
	for (const f of list(dir)) if (f !== `${keep}.jsonl`) rmSync(join(dir, f), { force: true });
}

/** Раз на запуск сервера: журнали тих, хто не повернувся. */
export function pruneJournals(dataDir: string, days = KEEP_DAYS) {
	const edge = Date.now() - days * 86400_000;
	for (const player of list(root(dataDir)))
		for (const f of list(join(root(dataDir), player))) {
			const path = join(root(dataDir), player, f);
			try {
				if (statSync(path).mtimeMs < edge) rmSync(path, { force: true });
			} catch {
				// уже прибрали
			}
		}
}

function list(dir: string): string[] {
	try {
		return readdirSync(dir);
	} catch {
		return [];
	}
}
