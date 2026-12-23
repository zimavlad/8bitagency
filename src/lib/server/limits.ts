import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { log } from './log';

/**
 * Запобіжник грошей: скільки сервер може витратити на моделі за київську добу й скільки брифів бере один гравець.
 * Файл <DATA_DIR>/limits.json переживає перезапуск і обнуляється з новим київським днем.
 * Куку гравця легко почистити, тому справжня межа — денна сума на сервер, а не ліміт гравця.
 */
export interface LimitConfig {
	dailyUsdCap: number;
	briefsPerDay: number;
	maxActiveRuns: number;
}
export type LimitCode = 'server_cap' | 'player_day' | 'busy';
export interface LimitHit {
	code: LimitCode;
	message: string;
}

/** Скільки тримаємо в резерві на кожен бриф, щоб розпочатий міг дограти. */
export const BRIEF_USD = 1;
/**
 * Найменше, що рахуємо за старт. Обірваний запит модель усе одно тарифікує, а витрату ми не бачимо:
 * без цього «почав — кинув — почистив куку» по колу обходив би денну суму. Чесний бриф коштує більше, тож його це не чіпає.
 */
export const START_USD = 0.1;

/** Порожнє, відʼємне чи не число — беремо звичайне значення; нуль — «зовсім не можна». */
function num(name: string, fallback: number): number {
	const raw = process.env[name]?.trim();
	if (!raw) return fallback;
	const n = Number(raw);
	return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function limitConfig(): LimitConfig {
	return {
		dailyUsdCap: num('DAILY_USD_CAP', 10),
		briefsPerDay: Math.floor(num('PLAYER_BRIEFS_PER_DAY', 5)),
		maxActiveRuns: Math.floor(num('MAX_ACTIVE_RUNS', 6))
	};
}

const KYIV = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Доба за Києвом, 'YYYY-MM-DD'. */
export function kyivDay(now = new Date()): string {
	const p = Object.fromEntries(KYIV.formatToParts(now).map((x) => [x.type, x.value]));
	return `${p.year}-${p.month}-${p.day}`;
}

interface Day {
	day: string;
	usd: number;
	/** Усі старти за день; на відміну від лічильника гравця, назад не повертаються. */
	starts: number;
	players: Record<string, number>;
}

/** Поки сервер не назвав теку, рахуємо лише в памʼяті: тести рушія не лишають файлів у ./data. */
let dir: string | null = null;
let cur: Day | null = null;

const file = () => join(dir!, 'limits.json');
const count = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0);

function today(): Day {
	const day = kyivDay();
	if (!cur && dir)
		try {
			const j = JSON.parse(readFileSync(file(), 'utf8')) as Partial<Day>;
			const players = Object.entries(j.players ?? {}).map(([p, n]) => [p, count(n)] as const);
			cur = { day: String(j.day), usd: count(j.usd), starts: count(j.starts), players: Object.fromEntries(players) };
		} catch (e) {
			if ((e as { code?: string }).code !== 'ENOENT') log('error', 'limits_unreadable', { msg: String(e).slice(0, 200) });
		}
	if (cur?.day !== day) cur = { day, usd: 0, starts: 0, players: {} };
	return cur;
}

function save() {
	if (!dir || !cur) return;
	try {
		mkdirSync(dir, { recursive: true });
		const tmp = `${file()}.tmp`;
		writeFileSync(tmp, JSON.stringify(cur));
		renameSync(tmp, file());
	} catch (e) {
		// Диск підвів — рахунок у памʼяті лишається, бриф через це не падає.
		log('error', 'limits_save_failed', { msg: String(e).slice(0, 200) });
	}
}

/** Сервер на старті каже, де лежить файл. */
export function openLimits(dataDir: string) {
	if (dir === dataDir) return;
	dir = dataDir;
	cur = null;
}

/** Для тестів: перечитати рахунок з цієї теки, як після перезапуску. */
export function resetLimits(dataDir: string) {
	dir = dataDir;
	cur = null;
}

const CAP_NEW = 'Денний ліміт сервера вичерпано. Нові брифи завтра.';
const CAP_RUN = 'Денний ліміт сервера вичерпано. Бриф почекає до завтра.';

/** Чи можна взяти новий бриф. Перевірка й noteStart ідуть в одному синхронному кроці, тож паралельні запити не прослизнуть. */
export function canStart(o: { player: string; owner: boolean; demo: boolean; activeRuns: number }): LimitHit | null {
	const c = limitConfig();
	if (o.activeRuns >= c.maxActiveRuns) return { code: 'busy', message: 'Зараз грає забагато людей. Спробуй за кілька хвилин.' };
	if (o.demo) return null;
	const d = today();
	const spent = Math.max(d.usd, d.starts * START_USD);
	if (spent + (o.activeRuns + 1) * BRIEF_USD > c.dailyUsdCap) return { code: 'server_cap', message: CAP_NEW };
	if (!o.owner && (d.players[o.player] ?? 0) >= c.briefsPerDay)
		return { code: 'player_day', message: `Сьогоднішні брифи скінчились (${c.briefsPerDay} на день). Наступний завтра.` };
	return null;
}

export function noteStart(player: string) {
	const d = today();
	d.players[player] = (d.players[player] ?? 0) + 1;
	d.starts += 1;
	save();
}

/** Бриф зірвався технічно: гравцеві спробу повертаємо. */
export function unNoteStart(player: string) {
	const d = today();
	if (!d.players[player]) return;
	d.players[player] -= 1;
	if (!d.players[player]) delete d.players[player];
	save();
}

/** Перед кожним платним запитом: денна сума — межа й для брифів, що вже йдуть. */
export function canSpend(): LimitHit | null {
	return today().usd >= limitConfig().dailyUsdCap ? { code: 'server_cap', message: CAP_RUN } : null;
}

/** Витрата будь-якого з двох рахунків. */
export function noteSpend(usd: number) {
	if (!count(usd)) return;
	today().usd += usd;
	save();
}

export const spentToday = () => today().usd;

/** Скільки брифів лишилось гравцеві сьогодні; null — ліміту нема. */
export function briefsLeft(player: string, owner: boolean, demo: boolean): number | null {
	if (owner || demo) return null;
	return Math.max(0, limitConfig().briefsPerDay - (today().players[player] ?? 0));
}
