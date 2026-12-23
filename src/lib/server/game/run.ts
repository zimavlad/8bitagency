import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	ALERT_STRESS, BLACKOUT_STEPS, BLACKOUT_STRESS, COMMS_ROUNDS, CONTENT, DAY_START, STEP_HOURS, CORE, EDIT_SLOTS, ELEMENT_OWNER, ELEMENT_TITLE, MAX_CLIENT_ROUNDS, REP_BY_IDEA, REP_DROPPED, REP_GIVEUP, REP_OWN, ROLE_NAME, ROLES,
	type AgentView, type Brief, type Burnout, type ClientVerdict, type ContentElement, type CoreCard, type ElementId, type ElementValue, type IdeaBundle, type LogoSpec,
	type Role, type RunPhase, type RunResult, type RunState, type Speaker, type Spot, type Staff, type StepKey
} from '$lib/types';
import { errFields, log } from '../log';
import { isAbortError, type CallPurpose, type ModelClient } from '../model/client';
import type { ImageModel } from '../model/images';
import { costUsd } from '../pricing';
import { rasterLogo } from '../raster';
import { advice, someAdviser, type Tip } from './adviser';
import { ADVISER_CARD, GPT_CARD, JUDGE_CARD, clientCard, systemFor } from './characters';
import { chance, pickSome } from './chance';
import { qualityOf } from './checks';
import type { EventPlan } from './events';
import { fake } from './fake';
import { concerns, culprit, guessKiller, guessState, nameAllowed, sameText, untouched } from './idea';
import type { CallEntry, ImageEntry, KeyedEntry, RunEntry, Turn } from './journal';
import { cardOf } from '$lib/case';
import { completePicks, energyOf, needFor, needsCringe, needsHint, pickMood, vibeOf, type PickRule } from '$lib/picks';
import { indexFor, search } from './kb';
import {
	ADD_POOL, AIR_CONTENT_POOL, AIR_POOL, FEAR_POOL, GPT_HABIT, GPT_QUESTION, SCHEMA, TV_POOL, StepError, briefBlock, fitMix, guide, mixSize, normAdviser, normClient, normContent, normGpt, normHuddle, normIdeas,
	normJudge, normLogo, normLogos, normNaming, normPositioning, normRead, normRename, normReposition, normReview, pairSchema, parseJson, prompt, readText, relogoSchema, request, reworkSchema, spoken,
	type ClientTurn, type Idea, type Mix, type Msg, type Pos, type Read, type Returned
} from './steps';
import { countTail, hintLine, hinted, namesCount, numbersFit, partingLine, pushedLine, said, vibeLine } from './vibe';

export interface Models {
	agent: string;
	/** Розбір брифу, позиціонування, ідея, назви, знаки — найсильніша модель (без неї — agent). */
	creative?: string;
	review: string;
	client: string;
	gpt: string;
}

export interface RunDeps {
	model: ModelClient;
	images: ImageModel;
	models: Models;
	dataDir: string;
	burnout: Burnout;
	morale: Burnout;
	hp?: Burnout;
	/** О котрій бриф почався (ігровий годинник). */
	clock?: number;
	/** Грейд і настрій кожного (junior/middle, образа після відмови в підвищенні). */
	staff?: Record<Role, Staff>;
	/** Тривога чи відключення світла за цей бриф; вирішено на старті. */
	plan?: EventPlan | null;
	/** Чи стоїть в офісі генератор. */
	generator?: boolean;
	/** Мінімальна тривалість кроку, мс: щоб гравець встигав читати. У тестах 0. */
	paceMs?: number;
	onChange?: (run: Run) => void;
	onFinish?: (run: Run) => void;
	onSpend?: (provider: 'claude' | 'gemini', usd: number) => void;
	/** Запит обірвали в дорозі: модель його тарифікує, а відповіді з ціною вже не буде. Оцінка — лише для денної межі. */
	onUnseen?: (usd: number) => void;
	/** Чи можна зараз витрачати: текст — чому ні. Питаємо перед кожним платним запитом. */
	canSpend?: () => string | null;
	/** Записати подію в журнал брифу. */
	journal?: (e: RunEntry) => void;
	/** Записане до перезапуску сервера: сценарій спершу мовчки проходить по ньому. */
	replay?: RunEntry[];
}

/** Рішення гравця, на яке чекає бриф. */
export type Decision = Turn | { action: 'again' };

/** Запис одного виклику моделі — для архіву прогону (бачити, що агенти думали насправді). */
export interface TraceEntry {
	t: string;
	purpose: CallPurpose | 'image';
	who: string;
	model: string;
	prompt: string;
	response: string;
	stop: string | null;
	ms: number;
	usd: number;
}

const NOTE_MAX = 280;
/** «все», «ок», крапка — не правка: у прогоні 15.10 «все» третім рядком пішло команді як вимога. */
const FILLER = /^(все|всьо|усе|це все|та все|ок|ok|ага|\.+|-+)[.!]*$/iu;
const realNotes = (notes: unknown[]) => notes.map((n) => String(n ?? '').trim()).filter((n) => n && !FILLER.test(n));

/** Для розкадровки — лише що в кадрі: без цитат, цифр, «акцій» і телефонів, щоб Gemini не малював плакат замість кадру. */
export function sceneOnly(x: string): string {
	// Лапки прибираємо разом із прийменником («в «Двері-Люкс»»): замість них стояло «a sign», і Gemini писав це в кадрі.
	const s = x
		.replace(/^[^,.:]{2,20}:\s*/u, '')
		.replace(/(^|\s)(?:в|у|на|з|із|від|до|для)\s+[«"“][^»"”]*[»"”]/giu, '$1')
		.replace(/[«"“][^»"”]*[»"”]/g, '')
		.replace(/[+]?\d[\d\s()−-]{4,}\d/g, '')
		.replace(/[−-]?\d+\s?%/g, '')
		.replace(/(АКЦІЯ|акці[яїю]|знижк\S*|QR-?код|сайт|телефон\S*|номер\S*)/giu, '')
		.replace(/\s{2,}/g, ' ')
		.replace(/\s+([,.;:])/g, '$1')
		.replace(/[,;:]+\./g, '.')
		.replace(/,\s*,/g, ',')
		.replace(/^[\s,.;:—-]+/, '')
		.trim();
	return s.length > 2 ? s : 'порожня табличка на стіні';
}
/** У своєму брифі гравець-клієнт може повернути роботу з правками до трьох разів на етап. */
const SELF_ROUNDS = 3;

/** Типові побажання клієнтів до платформи й реклами: з них щоразу випадково 3 підказки. */
const HINTS_CORE = [
	'логотип більший, щоб видно з маршрутки', 'золото в логотипі', 'щоб було «як у Києві»', 'назва англійською для солідності',
	'червоний, бо червоний продає', '{spouse} каже — надто сумно', 'щоб мама зрозуміла',
	'як у конкурента, тільки краще', 'більше кольорів, щоб весело', 'щоб пахло грошима', 'слоган у риму'
];
const HINTS_CONTENT = [
	'САЙТ великими', 'QR-код на пів банера', 'слово «АКЦІЯ»', 'номер телефону більший', '«-20%»', 'фото власника з котом', '«доставка безкоштовно»',
	'пʼять зірочок відгуків', '«ми в Instagram»', '«найкращі в місті»', 'адреса і схема проїзду', 'Viber, Telegram і WhatsApp іконки',
	'«працюємо без вихідних»', 'вибух-зірка «ХІТ»', 'мем з котом, щоб молодь', 'ще один логотип, про всяк випадок', 'юрист просить прибрати жарт', 'а що скажуть конкуренти', 'щоб пенсіонери не образились', 'прибрати слово, яке можуть не так зрозуміти',
	'у ролику продукт крупно, щоб було видно', 'ціна в кожному кадрі ролика', 'диктор у фіналі кричить «тільки цього тижня»', 'весь асортимент на полиці у фіналі ролика'
];

/** Що робить людина з каналом: зараз, готово, переробляє — щоб у картці не було «робить Threads: пости». */
const DOING: Record<ContentElement, [string, string, string]> = {
	threads: ['пише треди', 'треди готові', 'переписує треди'],
	instagram: ['малює банер', 'банер готовий', 'перемальовує банер'],
	reels: ['вигадує рілси', 'рілси готові', 'переробляє рілси'],
	youtube: ['пише сценарій ролика', 'сценарій готовий', 'переписує сценарій']
};

/** Що агент каже в баблі, коли біжить до Джіпітенка (сам запит до моделі — в GPT_QUESTION). */
const GPT_ASK = {
	read: (role: Role) => (role === 'strategist' ? 'Джіпітенко, що в цій ніші обіцяють усі? Хочу знати, чого не казати.' : 'Джіпітенко, які слова в цій ніші вже затерті до дірок?'),
	naming: 'Джіпітенко, накидай назв для цієї ніші. Мені треба знати, які вже зайняті.'
};

/** Чому крок не вдався — словами для гравця. broken: модель відповіла, але відповідь не годиться. */
function failText(e: unknown, broken: boolean): string {
	if (broken) return 'Відповідь прийшла зіпсована.';
	const status = (e as { status?: number })?.status;
	if (status === 401 || status === 403) return 'Сервер не прийняв ключ моделі.';
	if (status === 429 || (status && status >= 500)) return 'Модель перевантажена. Спробуй ще раз за хвилину.';
	return status ? 'Модель не прийняла запит.' : 'Нема звʼязку з моделлю.';
}

/** Скільки приблизно коштує обірваний запит: творчий, звичайний, дрібний, картинка. */
const UNSEEN_USD = { high: 0.3, medium: 0.1, low: 0.03, image: 0.05 };

/** Перед мовчазною другою спробою. Без темпу (тести) не чекаємо. */
const RETRY_MS = 1500;

/** Одне звернення до моделі разом із розбором відповіді: або готовий результат, або нічого. */
interface Unit<T> {
	/** Назва місця в сценарії: з неї і номера складається ключ у журналі. */
	label: string;
	purpose: CallPurpose;
	who: string;
	model: string;
	system: string;
	/** Функція — коли запит збирається з файлів: під час відновлення її не кличемо. */
	messages: Msg[] | (() => Promise<Msg[]>);
	schema: Record<string, unknown>;
	fake: () => unknown;
	take: (j: Record<string, unknown>) => T;
	/** Що сказати моделі в другій спробі, якщо перша відповідь неповна. */
	fix?: string;
	/** Бриф обійдеться без цього кроку: не вдалось — ідемо далі, а не чекаємо гравця. */
	soft?: boolean;
	/** Це не робота команди: темп не тримаємо, щоб гравець не чекав. */
	quick?: boolean;
}

const lastUser = (messages: Msg[]) => {
	const m = [...messages].reverse().find((x) => x.role === 'user');
	return typeof m?.content === 'string' ? m.content : JSON.stringify(m?.content ?? '');
};

/**
 * Один бриф. Порядок і «хто що бачить»:
 * 1. Стратегиня читає бриф сама (Four Points), іноді питає Джіпітенка.
 * 2. Радиться: копірайтер і дизайнер бачать бриф і її розбір, відповідають «ок/сумнів» (модель ревʼю, окремі розмови).
 * 3. Стратегиня — три позиціонування, гравець обирає одне; інсайт і напрям далі — від обраного.
 * 4. Копірайтер — три ідеї, кожна зі своєю назвою і слоганом; колеги кажуть про кожну по репліці; гравець обирає одну.
 * 5. Дизайнер — три знаки під обрану назву, гравець обирає один: це перша версія, «Принесли».
 * 6. Клієнт: два кола правок, на третьому він у захваті. Скільки правок обовʼязкові, залежить від вигляду команди.
 * 7. Після «так» суддя порівнює затверджене з першою версією: від стану ідеї залежить репутація.
 * 8. Після «так» — канали коротко + картинки Gemini, знову гравець і клієнт, потім оплата.
 *
 * Сценарій детермінований: усе, що приходить ззовні (відповіді моделей, картинки, рішення гравця, кава й піца),
 * іде в журнал. Після перезапуску сервера той самий сценарій проходить по журналу й далі йде наживо.
 */
export class Run {
	readonly state: RunState;
	readonly trace: TraceEntry[] = [];
	private abort = new AbortController();
	private history: Record<Role, Msg[]> = { strategist: [], copywriter: [], designer: [] };
	private locks: Record<Role, Promise<unknown>> = { strategist: Promise.resolve(), copywriter: Promise.resolve(), designer: Promise.resolve() };
	private read: Read | null = null;
	private pos: Pos = { positioning: '', role: '', enemy: '' };
	private waiter: { phases: RunPhase[]; resolve: (d: Decision) => void } | null = null;
	/** Кроки йдуть паралельно, тож на паузі може чекати кілька одразу. */
	private resume: (() => void)[] = [];
	/** Кроки, що не вдались і чекають «Спробувати ще раз». */
	private halted: (() => void)[] = [];
	/** Ключі кроків, що хоч раз стали й досі не вдались. */
	private failed = new Set<string>();
	private thinking: Partial<Record<Role, Pick<AgentView, 'status' | 'doing'>>> = {};
	/** Поки бриф відновлюється — записані події; null — наживо. */
	private queue: RunEntry[] | null = null;
	/** Хто в сценарії чекає на свій запис із журналу. */
	private asked = new Map<string, (e: KeyedEntry | null) => void>();
	/** Кава, піца чи генератор, що прийшли посеред відновлення. */
	private late: (() => void)[] = [];
	/** Котрий це крок роботи: від нього рахуємо, коли починається й минає подія в офісі. */
	private steps = 0;
	private sheltered = false;
	private generator: boolean;
	private counts = new Map<string, number>();
	/** Те, що дав команді керівник (кава, піца, похвала): лишається з нею, навіть коли бриф зірвався технічно. */
	private given = { stress: { strategist: 0, copywriter: 0, designer: 0 } as Burnout, morale: { strategist: 0, copywriter: 0, designer: 0 } as Burnout };
	private seq = 0;
	private coreAccepted = false;
	private contentAccepted = false;
	readonly burnoutDelta: Burnout = { strategist: 0, copywriter: 0, designer: 0 };
	readonly moraleDelta: Burnout = { strategist: 0, copywriter: 0, designer: 0 };

	constructor(readonly id: string, brief: Brief, private deps: RunDeps) {
		this.generator = !!deps.generator;
		this.state = {
			id,
			brief,
			phase: 'read',
			status: 'Команда відкриває бриф',
			paused: false,
			agents: {
				strategist: { status: 'idle', spot: 'desk', burnout: deps.burnout.strategist, morale: deps.morale.strategist, hp: deps.hp?.strategist ?? 100, doing: 'за столом' },
				copywriter: { status: 'idle', spot: 'desk', burnout: deps.burnout.copywriter, morale: deps.morale.copywriter, hp: deps.hp?.copywriter ?? 100, doing: 'за столом' },
				designer: { status: 'idle', spot: 'desk', burnout: deps.burnout.designer, morale: deps.morale.designer, hp: deps.hp?.designer ?? 100, doing: 'за столом' }
			},
			clientInOffice: false,
			elements: {},
			strategy: null,
			steps: [],
			task: null,
			rerolls: 0,
			changed: [],
			clock: deps.clock ?? DAY_START,
			options: [],
			editAvailable: false,
			clientRound: 0,
			speech: [],
			log: [],
			verdicts: [],
			result: null,
			error: null,
			demo: deps.model.demo,
			calls: 0,
			costUsd: 0,
			imagesUsd: 0
		};
		if (deps.replay) {
			this.queue = deps.replay;
			this.state.replaying = true;
		}
	}

	/* ─────────── події ─────────── */

	private emit() {
		// Відновлення гравець не бачить: одразу отримає стан, на якому бриф зупинився.
		if (!this.queue) this.deps.onChange?.(this);
	}

	private say(who: Speaker, text: string, kind: 'thought' | 'gpt' | 'client' | 'system' = 'thought', to?: Role, more?: string[]) {
		if (!text) return;
		const seq = ++this.seq;
		this.state.speech = [...this.state.speech.slice(-29), { seq, who, text, kind, to }];
		this.state.log = [...this.state.log.slice(-299), { seq, who, text, ...(more?.length ? { more } : {}) }];
		this.emit();
	}

	private note(text: string, more?: string[], spoiler = false) {
		this.state.log = [...this.state.log.slice(-299), { seq: ++this.seq, who: 'system', text, ...(more?.length ? { more } : {}), ...(spoiler ? { spoiler } : {}) }];
		this.emit();
	}

	private phase(p: RunPhase, status: string, spots?: Partial<Record<Role, Spot>>) {
		this.state.phase = p;
		this.state.status = status;
		if (spots) for (const r of ROLES) if (spots[r]) this.state.agents[r].spot = spots[r]!;
		if (!this.queue) log('info', 'run_phase', { run: this.id, phase: p });
		this.emit();
	}

	private agent(r: Role, status: RunState['agents'][Role]['status'], doing?: string) {
		this.state.agents[r].status = status;
		if (doing) this.state.agents[r].doing = doing;
		this.emit();
	}

	private tire(r: Role, n: number) {
		this.burnoutDelta[r] += n;
		this.state.agents[r].burnout = this.burnoutOf(r);
	}

	private burnoutOf(r: Role) {
		return Math.max(0, Math.min(100, this.deps.burnout[r] + this.burnoutDelta[r]));
	}

	private moraleOf(r: Role) {
		return Math.max(0, Math.min(100, this.deps.morale[r] + this.moraleDelta[r]));
	}

	/** Мораль: мінус — клієнт незадоволений, плюс — перемоги, похвала, піца. */
	private cheer(n: number, roles: Role[] = ROLES) {
		for (const r of roles) {
			this.moraleDelta[r] += n;
			this.state.agents[r].morale = this.moraleOf(r);
		}
	}

	/** Зміни від керівника під час брифу (кава, піца, похвала): дельти стресу й моралі. */
	adjust(stress: Partial<Record<Role, number>>, morale: Partial<Record<Role, number>>) {
		if (this.queue) {
			this.late.push(() => this.adjust(stress, morale));
			return;
		}
		this.write({ k: 'adjust', stress, morale });
		this.give(stress, morale);
	}

	private give(stress: Partial<Record<Role, number>>, morale: Partial<Record<Role, number>>) {
		for (const r of ROLES) {
			this.given.stress[r] += stress[r] ?? 0;
			this.given.morale[r] += morale[r] ?? 0;
			this.burnoutDelta[r] += stress[r] ?? 0;
			this.moraleDelta[r] += morale[r] ?? 0;
			this.state.agents[r].burnout = this.burnoutOf(r);
			this.state.agents[r].morale = this.moraleOf(r);
		}
		this.emit();
	}

	/** Купили генератор: якщо світла саме нема, воно зʼявляється одразу. */
	power(replayed = false) {
		if (this.queue && !replayed) {
			this.late.push(() => this.power());
			return;
		}
		if (this.generator || this.state.result) return;
		this.write({ k: 'power' });
		this.generator = true;
		if (this.state.event?.kind === 'blackout') {
			this.state.event = { kind: 'blackout', generator: true };
			this.note('Генератор працює.');
		}
	}

	/** Без світла й без генератора все довше. */
	private get dark() {
		return this.state.event?.kind === 'blackout' && !this.state.event.generator;
	}

	private get pace() {
		return (this.deps.paceMs ?? 0) * (this.dark ? 1.5 : 1);
	}

	/** Відключення світла триває кілька кроків роботи і минає саме. */
	private light() {
		const { plan } = this.deps;
		if (plan?.kind !== 'blackout') return;
		if (this.steps === plan.at) {
			this.state.event = { kind: 'blackout', generator: this.generator };
			this.note(this.generator ? 'Світла нема. Генератор працює.' : 'Світла нема. Працюємо повільніше.');
		} else if (this.steps === plan.at + BLACKOUT_STEPS) {
			delete this.state.event;
			this.note('Світло дали.');
		}
	}

	/** Випадкові «доїбки» під цей бриф і коло — щоб клієнт не просив щоразу знижку й акцію. */
	private hints(stage: 'core' | 'content', round: number): string[] {
		const pool = stage === 'core' ? HINTS_CORE : HINTS_CONTENT;
		const spouse = this.state.brief.client.gender === 'f' ? 'чоловік' : 'дружина';
		return pickSome(pool, 3, `${this.id}:${stage}:${round}`).map((h) => h.replace('{spouse}', spouse));
	}

	/** Скільки правок і яких: від 1 до 7, більшість — «повітря» й тупі питання, решта — «серйозні» зі страху. */
	private mix(stage: 'core' | 'content', round: number): Mix {
		// Двоє вирішують: щонайменше пара, що суперечить, і по дрібниці від кожного.
		const pair = !!this.second;
		const n = Math.max(pair ? 4 : 1, 1 + Math.floor(chance(`${this.id}:mix:${stage}:${round}`) * 5));
		let serious = Math.round((n * 2) / 5);
		const dumb = n - serious >= 2 ? 1 : n === 1 && chance(`${this.id}:dumb:${stage}:${round}`) > 0.5 ? 1 : 0;
		// У рекламі без класики («САЙТ», «АКЦІЯ») не буває, а з рекламним бюджетом до неї додається ще й телевізор.
		if (stage === 'content') serious = Math.max(serious, this.state.brief.budget && round === 1 ? 2 : 1);
		// Суперечлива пара забирає дві «серйозні», а класика в першому колі реклами має лишитись.
		if (pair) serious = Math.max(serious, stage === 'content' && round === 1 ? 3 : 2);
		const empty = Math.max(pair ? 2 - dumb : 0, n - serious - dumb);
		const from = (pool: string[], k: number, tag: string) => pickSome(pool, k, `${this.id}:${tag}:${stage}:${round}`);
		return { empty, dumb, serious, air: from(stage === 'core' ? AIR_POOL : AIR_CONTENT_POOL, empty, 'air'), fear: from(FEAR_POOL, serious, 'fear'), tv: from(TV_POOL, 1, 'tv')[0], ...(stage === 'core' ? { add: from(ADD_POOL, Math.max(1, serious), 'add') } : {}) };
	}

	/** Рівень 3: другий, без кого рішення нема. У своєму брифі вирішує лише гравець. */
	private get second() {
		return this.state.brief.custom ? undefined : this.state.brief.second;
	}

	/** Кому клієнт показав роботу між колами — щоразу комусь іншому. */
	private adviser(round: number): string {
		const f = this.state.brief.client.gender === 'f';
		const pool = [f ? 'чоловікові' : 'дружині', 'бухгалтерці', 'племінниці, яка веде інсту', 'партнерові по бізнесу', 'знайомому маркетологу з фейсбуку', 'мамі', 'сусідові по офісу'];
		return pool[Math.floor(chance(`${this.id}:adviser:${round}`) * pool.length)];
	}

	private sys(r: Role) {
		return systemFor(r, this.burnoutOf(r), this.moraleOf(r), this.deps.staff?.[r]);
	}

	/** Прогрес роботи між рішеннями гравця: скільки кроків і який зараз. */
	private work(stage: 'platform' | 'comms', total: number) {
		this.state.task = { stage, label: '', done: 0, total, at: Date.now(), pace: this.pace };
	}
	private step(label: string) {
		// кожен крок — це ігровий час: повний бриф з усіма колами переходить через ніч у ранок
		this.steps++;
		this.light();
		this.state.clock += STEP_HOURS;
		if (this.dark) {
			this.state.clock += STEP_HOURS;
			for (const r of ROLES) this.tire(r, BLACKOUT_STRESS);
		}
		if (this.state.task) this.state.task = { ...this.state.task, label, at: Date.now(), pace: this.pace };
		this.emit();
	}
	private tick() {
		if (this.state.task) this.state.task = { ...this.state.task, done: Math.min(this.state.task.total, this.state.task.done + 1), at: Date.now() };
		this.emit();
	}
	private idle() {
		this.state.task = null;
	}

	/** Запис етапу: що сталося, щоб гравець міг повернутись і переглянути. */
	private record(key: StepKey, lines: string[], logo?: LogoSpec) {
		const steps = [...this.state.steps];
		const i = steps.findIndex((x) => x.key === key);
		const cur = i >= 0 ? steps[i] : { key, lines: [] };
		const next = { ...cur, lines: [...cur.lines, ...lines.filter(Boolean)], ...(logo ? { logos: [...(cur.logos ?? []), logo] } : {}) };
		if (i >= 0) steps[i] = next;
		else steps.push(next);
		this.state.steps = steps;
	}

	private alive() {
		if (this.abort.signal.aborted) {
			const e = new Error('aborted');
			e.name = 'AbortError';
			throw e;
		}
	}

	/** Між кроками: якщо гравець поставив паузу — чекаємо. */
	private async gate() {
		this.alive();
		if (this.state.paused && !this.queue) await new Promise<void>((r) => this.resume.push(r));
		this.alive();
	}

	/**
	 * Те саме між кроками основного сценарію, коли ніхто не посеред роботи: якщо тут застала тривога, усі йдуть в укриття.
	 * Вибору нема навмисне: гра не питає, чи йти, і нічим не винагороджує того, хто лишився б.
	 */
	private async pass() {
		await this.gate();
		const { plan } = this.deps;
		if (plan?.kind !== 'alert' || this.sheltered || this.steps < plan.at) return;
		this.sheltered = true;
		const s = this.state;
		const text = 'Повітряна тривога. Команда в укритті.';
		const { status, task } = s;
		const doing = ROLES.map((r) => s.agents[r].doing);
		s.event = { kind: 'alert' };
		s.status = text;
		if (task) s.task = { ...task, label: text, at: Date.now() };
		for (const r of ROLES) s.agents[r].doing = 'в укритті';
		this.note(text);
		if (!this.queue && this.deps.paceMs) await new Promise((r) => setTimeout(r, this.deps.paceMs));
		await this.gate();
		for (const r of ROLES) this.tire(r, ALERT_STRESS);
		s.clock += 1;
		delete s.event;
		s.status = status;
		if (task) s.task = { ...task, at: Date.now() };
		for (const [i, r] of ROLES.entries()) s.agents[r].doing = doing[i];
		this.note('Відбій. Повертаємось до роботи.');
	}

	private wake() {
		for (const r of this.resume.splice(0)) r();
	}

	setPaused(on: boolean) {
		if (this.state.phase === 'done') return;
		this.state.paused = on;
		if (!on) this.wake();
		this.emit();
	}

	/* ─────────── журнал ─────────── */

	private write(e: RunEntry) {
		if (!this.queue && !this.state.result) this.deps.journal?.(e);
	}

	/** Ключ беремо в мить звернення, до будь-якого очікування: паралельні кроки мають різні назви, тож порядок відповідей його не міняє. */
	private key(label: string): string {
		const n = this.counts.get(label) ?? 0;
		this.counts.set(label, n + 1);
		return `${label}#${n}`;
	}

	/** Записане до перезапуску або null, якщо цього ще не було. */
	private async recorded<K extends KeyedEntry['k']>(k: K, key: string): Promise<Extract<KeyedEntry, { k: K }> | null> {
		if (!this.queue) return null;
		const e = await new Promise<KeyedEntry | null>((r) => this.asked.set(key, r));
		this.alive();
		if (e && e.k !== k) throw new Error(`журнал: ${key} — це ${e.k}`);
		return e as Extract<KeyedEntry, { k: K }> | null;
	}

	/**
	 * Віддає сценарію записане рівно в тому порядку, в якому воно сталося: наступне — лише коли сценарій зупинився.
	 * Між записами він чекає тільки на них, тож один оберт циклу подій — і він точно став.
	 */
	private async restore(entries: RunEntry[]) {
		const settle = () => new Promise<void>((r) => setImmediate(r));
		for (const [i, e] of entries.entries()) {
			await settle();
			if (this.state.result) return;
			if (e.k === 'adjust') this.give(e.stress, e.morale);
			else if (e.k === 'power') this.power(true);
			else if (e.k === 'halt') this.failed.add(e.step);
			else if (e.k === 'decide') {
				const no = this.state.phase === e.phase ? this.accept(e.d) : `бриф на етапі ${this.state.phase}, а рішення для ${e.phase}`;
				if (no) return this.collapse('replay_failed', new Error(`запис ${i}: ${no}`));
			} else {
				const take = this.asked.get(e.key);
				if (!take) return this.collapse('replay_failed', new Error(`запис ${i}: ${e.key} ніхто не чекає`));
				this.asked.delete(e.key);
				take(e);
			}
		}
		await settle();
		if (this.state.result) return;
		this.live();
		log('info', 'run_replayed', { run: this.id, phase: this.state.phase, entries: entries.length });
		for (const f of this.late.splice(0)) f();
		this.emit();
	}

	/** Записане скінчилось: далі справжні моделі й справжній гравець. */
	private live() {
		this.queue = null;
		delete this.state.replaying;
		for (const r of this.asked.values()) r(null);
		this.asked.clear();
	}

	/* ─────────── виклики ─────────── */

	/** Один запит і, якщо найсильніша модель відмовила, той самий хід основною. Рахуємо все, що оплачено. */
	private async exchange(o: Unit<unknown>, messages: Msg[], spent: { calls: number; usd: number }) {
		const started = Date.now();
		// Творчі кроки думають довше: з effort low модель віддає першу чернетку і не перевіряє себе.
		const deep = o.purpose === 'read' || o.purpose === 'core';
		const mid = o.purpose === 'content' || o.purpose === 'rework';
		const send = async (model: string) => {
			const effort = deep ? 'high' : mid ? 'medium' : 'low';
			const r = await this.deps.model.call(request({ model, system: o.system, messages, schema: o.schema, effort, maxTokens: deep ? 16000 : mid ? 8000 : 4000 }), {
				purpose: o.purpose,
				who: `${this.id}:${o.who}`,
				signal: this.abort.signal,
				fake: o.fake
			}).catch((e) => {
				if (this.abort.signal.aborted && !this.deps.model.demo) this.deps.onUnseen?.(UNSEEN_USD[effort]);
				throw e;
			});
			const usd = costUsd(r.model, r.usage);
			spent.calls++;
			spent.usd += usd;
			this.state.calls++;
			this.state.costUsd += usd;
			this.deps.onSpend?.('claude', usd);
			this.trace.push({ t: new Date().toISOString(), purpose: o.purpose, who: o.who, model: r.model, prompt: lastUser(messages), response: r.text, stop: r.stopReason, ms: Date.now() - started, usd });
			this.alive();
			return r;
		};
		let r = await send(o.model);
		// Найсильніша модель інколи відмовляє на звичайний бриф (живий тест 16.10: ідея для магазину дверей, порожня відповідь).
		// Тоді той самий хід робить основна модель — вона на цих брифах відмов не давала.
		if (r.stopReason === 'refusal' && o.model !== this.deps.models.agent) {
			log('warn', 'refusal_fallback', { run: this.id, who: o.who, purpose: o.purpose, from: o.model, to: this.deps.models.agent });
			r = await send(this.deps.models.agent);
		}
		if (r.stopReason === 'refusal') throw new StepError('модель відмовилась відповідати на цей бриф');
		if (r.stopReason === 'max_tokens') throw new StepError('відповідь обірвалась на півслові');
		return r;
	}

	/**
	 * Крок із моделлю. Записаний у журналі — беремо звідти, безкоштовно. Наживо: одна мовчазна друга спроба,
	 * далі бриф чекає гравця. У журнал і в розмову йде лише відповідь, яку вже розібрали.
	 */
	private async unit<T>(o: Unit<T>, key = this.key(o.label)): Promise<{ value: T; text: string }> {
		this.alive();
		const old = await this.recorded('call', key);
		if (old) {
			this.state.calls += old.calls;
			this.state.costUsd += old.usd;
			this.trace.push({ t: old.t, purpose: o.purpose, who: o.who, model: old.model, prompt: old.prompt, response: old.text, stop: old.stop, ms: old.ms, usd: old.usd });
			this.failed.delete(key);
			if (old.error) throw new StepError(old.error);
			return { value: o.take(parseJson(old.text)), text: old.text };
		}
		const base = typeof o.messages === 'function' ? await o.messages() : o.messages;
		const spent = { calls: 0, usd: 0 };
		let fix: Msg[] = [];
		for (let tries = 1; ; tries++) {
			await this.budget(key);
			const started = Date.now();
			const save = (e: Partial<CallEntry>) => this.write({ k: 'call', key, t: new Date().toISOString(), model: o.model, prompt: lastUser(base), text: '', stop: null, ms: Date.now() - started, ...spent, ...e });
			let text = '';
			let json: Record<string, unknown> | null = null;
			try {
				const r = await this.exchange(o, [...base, ...fix], spent);
				text = r.text;
				json = parseJson(text);
				const value = o.take(json);
				save({ model: r.model, text, stop: r.stopReason });
				this.failed.delete(key);
				const left = (o.quick ? 0 : this.pace) - (Date.now() - started);
				if (left > 0) await new Promise((res) => setTimeout(res, left));
				this.alive();
				return { value, text };
			} catch (e) {
				// Бриф уже кинули: хай як назвалась помилка, чекати гравця нема чого.
				this.alive();
				if (isAbortError(e)) throw e;
				log('warn', 'step_failed', { run: this.id, key, tries, ...errFields(e) });
				if (o.soft) {
					save({ error: String((e as Error).message ?? e).slice(0, 200) });
					throw e;
				}
				if (tries === 1) {
					fix = json && o.fix ? [{ role: 'assistant', content: text }, { role: 'user', content: o.fix + guide(o.schema) }] : [];
					if (this.deps.paceMs) await new Promise((res) => setTimeout(res, RETRY_MS));
					this.alive();
					continue;
				}
				await this.halt(failText(e, !!text || e instanceof StepError), 'model', key);
				fix = [];
				tries = 0;
			}
		}
	}

	/** Денний ліміт сервера: бриф чекає, нічого не губиться. */
	private async budget(key: string) {
		for (let no: string | null | undefined; (no = this.deps.canSpend?.()); ) await this.halt(no, 'limit', key);
	}

	/** Крок не вдався: бриф стоїть, поки гравець не натисне «Спробувати ще раз» або «Кинути». Паралельні збої чекають разом. */
	private async halt(message: string, code: 'model' | 'limit', key: string) {
		this.alive();
		if (!this.failed.has(key)) {
			this.failed.add(key);
			this.write({ k: 'halt', step: key });
		}
		if (!this.halted.length) {
			this.state.stuck = { phase: this.state.phase, status: this.state.status, message, code };
			this.thinking = {};
			for (const r of ROLES) {
				const a = this.state.agents[r];
				if (a.status === 'thinking' || a.status === 'gpt') this.thinking[r] = { status: a.status, doing: a.doing };
			}
			for (const r of ROLES) if (this.thinking[r]) this.agent(r, 'idle', 'чекає');
			this.phase('stuck', 'Крок не вдався');
		}
		await new Promise<void>((r) => this.halted.push(r));
		this.alive();
	}

	private again(): string | null {
		const { stuck } = this.state;
		if (!stuck) return 'Зараз нема чого повторювати.';
		delete this.state.stuck;
		// Хто за цей час закінчив своє, до роботи не вертається.
		for (const r of ROLES) if (this.thinking[r] && this.state.agents[r].status === 'idle') Object.assign(this.state.agents[r], this.thinking[r]);
		this.phase(stuck.phase, stuck.status);
		for (const r of this.halted.splice(0)) r();
		return null;
	}

	/** Найсильніша модель — на роботу команди, яку гравець бачить як її власну: розбір, платформа, перша реклама, правки керівника. */
	private get creative() {
		return this.deps.models.creative ?? this.deps.models.agent;
	}

	/** Хід у власній розмові агента: історія лише дописується, ходи одного агента — по черзі. */
	private ask<T>(role: Role, purpose: CallPurpose, label: string, user: string, schema: Record<string, unknown>, fakeFn: () => unknown, take: (j: Record<string, unknown>) => T, o: { strong?: boolean; fix?: string } = {}): Promise<T> {
		const key = this.key(label);
		const job = this.locks[role].catch(() => undefined).then(async () => {
			const messages: Msg[] = [...this.history[role], { role: 'user', content: user + guide(schema) }];
			const model = o.strong || purpose === 'read' || purpose === 'core' ? this.creative : this.deps.models.agent;
			const { value, text } = await this.unit({ label, purpose, who: role, model, system: this.sys(role), messages, schema, fake: fakeFn, take, fix: o.fix }, key);
			// В історії лише текст: системний текст ролі міняється з утомою й настроєм, а блоки thinking з чужим system API відхиляє.
			this.history[role] = [...messages, { role: 'assistant', content: [{ type: 'text', text }] }];
			this.tire(role, 3);
			return value;
		});
		this.locks[role] = job;
		return job;
	}

	/** Окремий виклик без історії агента (порада колезі, клієнт, суддя). */
	private async once<T>({ user, ...o }: Omit<Unit<T>, 'messages'> & { user: string | (() => Promise<string>) }): Promise<T> {
		const messages = (text: string): Msg[] => [{ role: 'user', content: text + guide(o.schema) }];
		return (await this.unit({ ...o, messages: typeof user === 'string' ? messages(user) : async () => messages(await user()) })).value;
	}

	private async maybeGpt(role: Role, step: 'read' | 'naming'): Promise<string | undefined> {
		if (chance(`${this.id}:${role}:${step}`) >= GPT_HABIT[role]) return undefined;
		const question = step === 'read' ? GPT_QUESTION.read(role, this.state.brief) : GPT_QUESTION.naming(this.state.brief);
		this.agent(role, 'gpt', 'радиться з Джіпітенком');
		this.say(role, step === 'read' ? GPT_ASK.read(role) : GPT_ASK.naming, 'system');
		let source = '';
		const g = await this.once({
			label: `gpt:${role}:${step}`, purpose: 'gpt', who: `gpt:${role}`, model: this.deps.models.gpt, system: GPT_CARD,
			user: async () => {
				const chunks = search(await indexFor(this.deps.dataDir, role), `${this.state.brief.client.business} ${this.state.brief.text} ${question}`, 3);
				source = chunks[0]?.source ?? '';
				return prompt.gpt(role, question, chunks);
			},
			schema: SCHEMA.gpt, fake: () => fake.gpt(source), take: normGpt
		});
		this.say('gpt', g.source && g.source !== 'загальні знання' ? `${g.answer} (підглянув у базі)` : g.answer, 'gpt', role);
		this.agent(role, 'thinking');
		return g.answer;
	}

	/* ─────────── гравець ─────────── */

	private wait(phases: RunPhase[]): Promise<Decision> {
		this.state.asking = true;
		this.emit();
		return new Promise((resolve) => (this.waiter = { phases, resolve }));
	}

	/** Рішення гравця. Повертає текст помилки або null. */
	decide(d: Decision): string | null {
		if (this.queue) return 'Бриф відновлюється. Спробуй за мить.';
		return d.action === 'again' ? this.again() : this.accept(d);
	}

	private accept(d: Turn): string | null {
		const w = this.waiter;
		if (!w || !w.phases.includes(this.state.phase)) return 'Зараз команда не чекає твого рішення.';
		const p = this.state.phase;
		if (d.action === 'feedback' || (d.action === 'continue' && (p === 'client_core' || p === 'client_content'))) {
			if (!this.state.brief.custom || (p !== 'client_core' && p !== 'client_content')) return 'Зараз не твоя черга як клієнта.';
			if (d.action === 'feedback') {
				if (this.state.clientRound > SELF_ROUNDS) return 'Три кола правок минуло — тепер тільки «беру».';
				const notes = realNotes(d.notes);
				if (!notes.length) return 'Напиши хоча б одну правку.';
				if (notes.length > EDIT_SLOTS || notes.some((n) => n.length > NOTE_MAX)) return `До ${EDIT_SLOTS} правок по ${NOTE_MAX} знаків.`;
				d = { action: 'feedback', notes };
			}
		} else if (d.action === 'more') {
			if (p !== 'pick_name' && p !== 'pick_position' && p !== 'pick_logo') return 'Зараз нема з чого обирати.';
			if (!this.state.rerolls) return 'Команда більше не може: обери з того, що є.';
		} else if (d.action === 'pick') {
			const n = p === 'pick_name' ? this.state.options.length : p === 'pick_position' ? (this.state.posOptions?.length ?? 0) : p === 'pick_logo' ? (this.state.logoOptions?.length ?? 0) : -1;
			if (n < 0) return 'Зараз нема з чого обирати.';
			if (!Number.isInteger(d.index) || d.index < 0 || d.index >= n) return 'Нема такого варіанта.';
		} else if (d.action === 'submit') {
			if (p !== 'player_core' && p !== 'player_content') return 'Зараз нема чого показувати клієнту.';
		} else if (d.action === 'edit') {
			if (p !== 'player_core' && p !== 'player_content') return 'Зараз правки не приймаються.';
			if (!this.state.editAvailable) return 'Раунд правок на цьому етапі вже використано.';
			const notes = realNotes(d.notes);
			if (!notes.length) return 'Напиши хоча б одну правку.';
			if (notes.length > EDIT_SLOTS) return `Не більше ${EDIT_SLOTS} правок.`;
			if (notes.some((n) => n.length > NOTE_MAX)) return `Кожна правка — до ${NOTE_MAX} знаків.`;
			d = { action: 'edit', notes };
		} else if (d.action === 'retry' || d.action === 'giveup' || d.action === 'continue') {
			if (p !== 'client_decision_core' && p !== 'client_decision_content') return 'Зараз клієнт не чекає відповіді.';
			const v = this.state.verdicts.at(-1)?.verdict;
			if (d.action === 'continue' && v === 'rework') return 'Клієнт чекає: ще коло чи кидаємо проєкт?';
			if (d.action !== 'continue' && v !== 'rework') return 'Тут лише «далі».';
			if (d.action === 'retry' && d.picks) {
				const n = this.state.verdicts.at(-1)?.demands.length ?? 0;
				const last = this.state.verdicts.at(-1);
				const picks = [...new Set(d.picks)].filter((i) => i >= 0 && i < n).sort((a, b) => a - b);
				// Нічого не брати можна, лише коли клієнт сам дозволив лишити все як є.
				if (!picks.length && last?.need !== 0) return 'Познач хоча б одну правку.';
				if (last?.clash?.every((i) => picks.includes(i))) return 'Ці дві правки суперечать одна одній. Обери чию.';
				d = { action: 'retry', picks };
			}
		}
		this.write({ k: 'decide', phase: p, d });
		this.waiter = null;
		delete this.state.asking;
		w.resolve(d);
		return null;
	}

	/* ─────────── сценарій ─────────── */

	start() {
		this.play().catch((e) => this.collapse(this.queue ? 'replay_failed' : 'run_failed', e));
		if (this.queue) void this.restore(this.queue);
	}

	/** Несподіване: журнал не сходиться зі сценарієм або баг. Гравець не винен, тож бриф повертається у вхідні. */
	private collapse(ev: string, e: unknown) {
		if (isAbortError(e) || this.state.result) return;
		log('error', ev, { run: this.id, phase: this.state.phase, ...errFields(e) });
		this.stop();
		this.finish('dropped', true);
	}

	private async play() {
		const b = this.state.brief;
		// Свій бриф: клієнт — сам гравець, кумедний лисий тіп; правки пише сам.
		if (b.custom) {
			this.teamBrief = b;
			this.state.brief = { ...b, client: { ...b.client, name: 'Ти', role: 'замовник', gender: 'm', look: 'leather', archetype: 'лисий, при грошах і точно знає, як краще', voice: '' } };
			this.emit();
		}
		this.note(b.custom ? `Твій бриф: ${b.client.business}. Чек ${b.fee.toLocaleString('uk-UA')} ₴.` : `Новий бриф: ${b.client.name}, ${b.client.business}. Чек ${b.fee.toLocaleString('uk-UA')} ₴.`);

		// 1. стратегиня читає сама
		this.work('platform', 4);
		this.step('Стратегиня шукає, чого насправді боїться клієнт');
		this.phase('read', 'Стратегиня читає бриф', { strategist: 'desk', copywriter: 'desk', designer: 'desk' });
		this.agent('copywriter', 'idle', 'чекає на стратегиню');
		this.agent('designer', 'idle', 'чекає на стратегиню');
		await this.pass();
		this.agent('strategist', 'thinking', 'читає бриф');
		const gpt = await this.maybeGpt('strategist', 'read');
		this.read = await this.ask('strategist', 'read', 'read', prompt.read(b, gpt), SCHEMA.read, () => fake.read(b, !!gpt), normRead);
		this.say('strategist', this.read.thought, 'thought', undefined, readText(this.read).split('\n'));
		this.state.strategy = { problem: this.read.problem, insight: this.read.insight, advantage: this.read.advantage, direction: this.read.direction };
		this.record('strategy', readText(this.read).split('\n'));
		if (this.read.gptTake) this.note(`Стратегиня про Джіпітенка: ${this.read.gptTake}`);
		this.tick();

		// 2. радиться з колегами
		await this.pass();
		this.step('Нарада біля столу. Копірайтер уже має три назви, хоч бриф ще не дочитав');
		this.phase('huddle', 'Стратегиня радиться з колегами', { strategist: 'table', copywriter: 'table', designer: 'table' });
		this.agent('strategist', 'idle', 'розповідає напрям');
		this.say('strategist', this.read.direction, 'thought');
		const notes = await Promise.all((['copywriter', 'designer'] as const).map(async (r) => {
			await this.gate();
			this.agent(r, 'thinking', 'слухає стратегиню');
			const h = await this.once({
				label: `huddle:${r}`, purpose: 'review', who: r, model: this.deps.models.agent, system: this.sys(r),
				user: prompt.huddle(r, b, this.read!), schema: SCHEMA.huddle, fake: () => fake.huddle(r), take: normHuddle
			});
			this.tire(r, 2);
			this.say(r, h.thought, 'thought', undefined, [`${h.ok ? 'Ок' : 'Сумнів'}: ${h.note}`]);
			this.agent(r, 'done', h.ok ? 'погодився' : 'має сумнів');
			return { role: r as Role, text: `${h.ok ? 'ок' : 'сумнів'} — ${h.note}` };
		}));
		this.record('strategy', notes.map((n) => `${ROLE_NAME[n.role]}: ${n.text}`));
		this.tick();

		// 3. позиціонування
		await this.pass();
		this.step('Стратегиня втискає суть в одне речення');
		this.phase('position', 'Стратегиня формулює позиціонування', { strategist: 'board', copywriter: 'desk', designer: 'desk' });
		this.agent('strategist', 'thinking', 'пише позиціонування');
		// Погодження 1 з 3: стратегиня приносить три позиціонування, керівник обирає одне.
		let p = await this.ask('strategist', 'core', 'positioning', prompt.positioning(notes), SCHEMA.positioning, () => fake.positioning(b), normPositioning);
		const posTried: string[] = [];
		this.state.rerolls = 2;
		let posPick = 0;
		for (;;) {
			this.state.posOptions = p.options;
			this.say('strategist', p.thought, 'thought', undefined, p.options.map((o) => `${o.text} (роль: ${o.role}, ворог: ${o.enemy})`));
			this.agent('strategist', 'idle', 'чекає твого вибору');
			this.tick();
			this.idle();
			this.phase('pick_position', 'Твій хід: обери позиціонування', { strategist: 'table', copywriter: 'table', designer: 'table' });
			const d = await this.wait(['pick_position']);
			if (d.action === 'pick') { posPick = d.index; break; }
			this.state.rerolls--;
			posTried.push(...p.options.map((o) => o.text));
			this.record('strategy', p.options.map((o) => `Забраковано: ${o.text}`));
			this.work('platform', 1);
			this.step('Стратегиня стирає дошку. Три кути — у кошик');
			this.phase('position', 'Стратегиня шукає інші кути', { strategist: 'board' });
			this.agent('strategist', 'thinking', 'шукає інші кути');
			p = await this.ask('strategist', 'core', 'positioning', prompt.repositioning(posTried), SCHEMA.positioning, () => fake.positioning(b, 2 - this.state.rerolls), normPositioning);
		}
		this.state.rerolls = 0;
		const pc = p.options[posPick];
		// попереду ідея й назви — найдовші кроки, смужка прогресу має бути видна
		this.work('platform', 2);
		this.pos = { positioning: pc.text, role: pc.role, enemy: pc.enemy };
		this.setEl('positioning', pc.text, [`Роль: ${pc.role}`, `Ворог: ${pc.enemy}`], { why: pc.why, rejected: p.options.filter((_, i) => i !== posPick).map((o) => ({ text: o.text, reason: o.why })) });
		this.record('strategy', p.options.map((o, i) => `${i === posPick ? 'Обрано' : 'Варіант'}: ${o.text} (роль: ${o.role}, ворог: ${o.enemy})`));
		this.note(`Ти обрав позиціонування: ${pc.text}`);
		// Інсайт і напрям далі — від обраного кута: інакше ідея стояла б на розборі, якого гравець не обирав.
		this.read = { ...this.read, insight: pc.insight || this.read.insight, direction: pc.direction || this.read.direction };
		this.state.strategy = { problem: this.read.problem, insight: this.read.insight, advantage: this.read.advantage, direction: this.read.direction };
		this.record('strategy', [`Інсайт під обране: ${this.read.insight}`, `Напрям: ${this.read.direction}`]);
		this.history.strategist.push({ role: 'user', content: `Керівник обрав позиціонування: ${pc.text} Роль: ${pc.role}. Ворог: ${pc.enemy}. Інсайт тепер: ${this.read.insight} Напрям: ${this.read.direction}` }, { role: 'assistant', content: '{"ok":true}' });
		// Бриф і розбір ідуть колегам уже після вибору: в їхній розмові є лише той інсайт, з яким працюємо.
		for (const n of notes) this.history[n.role].push({ role: 'user', content: prompt.team(b, this.read, n.text) }, { role: 'assistant', content: '{"ok":true}' });
		this.agent('strategist', 'done', 'позиціонування погоджене');

		// 4. три ідеї, кожна зі своєю назвою і слоганом; гравець обирає одну разом з усім
		await this.pass();
		this.step('Копірайтер вигадує, про що напишуть у Threads');
		this.phase('naming', 'Копірайтер шукає ідеї', { strategist: 'coffee' });
		this.agent('copywriter', 'thinking', 'вигадує ідеї');
		const picked = this.read;
		let ideas = await this.ideas(prompt.idea(this.pos, picked, b.budget));
		this.tick();
		let bundles = await this.bundle(ideas, [], true);
		const tried: string[] = [];
		const shown: IdeaBundle[] = [];
		this.state.rerolls = 2;
		let pick: { action: 'pick'; index: number };
		for (;;) {
			this.state.bundles = bundles;
			this.state.options = bundles.map((o) => ({ name: o.name, slogan: o.slogan, why: o.why }));
			shown.push(...bundles);
			this.agent('copywriter', 'idle', 'чекає твого вибору');
			this.tick();
			this.idle();
			this.phase('pick_name', 'Твій хід: обери ідею з назвою і слоганом', { copywriter: 'table', strategist: 'table', designer: 'table' });
			const d = await this.wait(['pick_name']);
			if (d.action === 'pick') { pick = d; break; }
			this.state.rerolls--;
			tried.push(...bundles.map((o) => `${o.idea} (${o.name} — «${o.slogan}»)`));
			this.record('name', bundles.map((o) => `Забраковано: ${o.name} — «${o.slogan}». ${o.idea}`));
			this.work('platform', 2);
			this.step('Копірайтер починає новий список. Старий не викидає');
			this.phase('naming', 'Копірайтер шукає інші ідеї', { copywriter: 'desk', strategist: 'desk', designer: 'desk' });
			this.agent('copywriter', 'thinking', 'шукає інші ідеї');
			ideas = await this.ideas(prompt.reideas(tried), 2 - this.state.rerolls);
			this.tick();
			bundles = await this.bundle(ideas, shown.map((o) => `${o.name} — «${o.slogan}»`), false);
		}
		this.state.rerolls = 0;
		const chosen = bundles[pick.index];
		const others = bundles.filter((_, i) => i !== pick.index);
		this.banned = [...new Set(shown.map((o) => o.name).filter((x) => !sameText(x, chosen.name)))];
		this.setEl('idea', chosen.idea, chosen.how ? [chosen.how] : [], { rejected: others.map((o) => ({ text: o.idea, reason: o.how })) });
		this.setEl('name', chosen.name, [], { why: chosen.why, rejected: others.map((o) => ({ text: o.name, reason: o.slogan })) });
		this.setEl('slogan', chosen.slogan, [], { why: chosen.why });
		this.record('name', bundles.map((o, i) => `${i === pick.index ? 'Обрано' : 'Варіант'}: ${o.name} — «${o.slogan}». ${o.idea}`));
		this.note(`Ти обрав: ${chosen.name} — «${chosen.slogan}»`, [chosen.idea, chosen.how].filter(Boolean));
		this.history.copywriter.push({ role: 'user', content: `Керівник обрав пакет. Ідея: ${chosen.idea}${chosen.how ? ` Як живе: ${chosen.how}` : ''} Назва: ${chosen.name}. Слоган: «${chosen.slogan}». Решту забудь.` }, { role: 'assistant', content: '{"ok":true}' });

		// 5. знак
		await this.pass();
		this.work('platform', 1);
		this.step('Дизайнер мовчки малює знак');
		this.phase('logo', 'Дизайнер малює знак', { designer: 'desk', copywriter: 'desk' });
		this.agent('designer', 'thinking', 'малює знаки');
		// Погодження 3 з 3: три знаки, керівник обирає один — і платформа одразу йде клієнту.
		let lgs = await this.drawLogos(prompt.logos(this.pos, chosen.name, chosen.slogan, chosen.idea));
		const logoTried: string[] = [];
		this.state.rerolls = 2;
		let logoPick = 0;
		for (;;) {
			this.state.logoOptions = lgs.options;
			for (const o of lgs.options) this.record('logo', [o.concept], o.logo);
			this.say('designer', lgs.thought, 'thought', undefined, lgs.options.map((o) => o.concept));
			this.agent('designer', 'idle', 'чекає твого вибору');
			this.tick();
			this.idle();
			this.phase('pick_logo', 'Твій хід: обери знак', { designer: 'table', copywriter: 'table', strategist: 'table' });
			const d = await this.wait(['pick_logo']);
			if (d.action === 'pick') { logoPick = d.index; break; }
			this.state.rerolls--;
			logoTried.push(...lgs.options.map((o) => o.concept));
			this.work('platform', 1);
			this.step('Дизайнер мовчки бере новий аркуш');
			this.phase('logo', 'Дизайнер малює інші знаки', { designer: 'desk' });
			this.agent('designer', 'thinking', 'малює інші знаки');
			lgs = await this.drawLogos(prompt.relogos(logoTried), 2 - this.state.rerolls);
		}
		this.state.rerolls = 0;
		const lg = lgs.options[logoPick];
		this.setEl('logo', lg.concept, [], { logo: lg.logo, why: lgs.thought });
		this.record('logo', [`Обрано: ${lg.concept}`]);
		this.note(`Ти обрав знак: ${lg.concept}`);
		this.history.designer.push({ role: 'user', content: `Керівник обрав знак: ${lg.concept}` }, { role: 'assistant', content: '{"ok":true}' });
		this.agent('designer', 'done', 'знак погоджений');

		// Перша версія: з нею суддя порівняє затверджене, і вона ж стане лівою колонкою фіналу.
		this.state.first = cardOf(this.state.elements);

		// 6–7. платформа погоджена тобою по частинах — одразу клієнту
		this.coreAccepted = await this.stage('core', true);
		if (!this.coreAccepted) return this.finish('reject');

		// 8. канали
		await this.pass();
		this.phase('content', 'Платформу взяли. Команда робить рекламу', { strategist: 'desk', copywriter: 'desk', designer: 'desk' });
		this.work('comms', CONTENT.length + 1);
		this.step('Пишуть пости, рілси й сценарій ролика');
		// Суддя йде поруч із рекламою: гравцеві на нього не чекати.
		await Promise.all([this.judge(), ...CONTENT.map((id) => this.contentStep(id).then(() => this.tick()))]);
		this.step('Дизайнер малює банер і розкадровку ролика');
		await this.images();
		this.tick();
		this.contentAccepted = await this.stage('content');
		this.finish(this.contentAccepted ? 'ok' : 'reject');
	}

	/** Назви, які гравець бачив і не обрав, а також ті, що вже замінили за правкою: назад не повертаються. */
	private banned: string[] = [];

	private async ideas(text: string, reroll = 0): Promise<Idea[]> {
		const r = await this.ask('copywriter', 'core', 'idea', text, SCHEMA.idea, () => fake.ideas(this.state.brief.id, reroll), normIdeas, { fix: 'Ідей менше трьох. Дай рівно 3 у полі ideas, кожна зі своїм предметом і своїм рядком how.' });
		this.say('copywriter', r.thought, 'thought', undefined, r.ideas.map((x) => [x.idea, x.how].filter(Boolean).join(' — ')));
		return r.ideas;
	}

	/** До трьох ідей — назви й слогани; поки копірайтер їх шукає, двоє колег кажуть про кожну ідею по репліці. */
	private async bundle(ideas: Idea[], tried: string[], gpt: boolean): Promise<IdeaBundle[]> {
		await this.pass();
		this.step('Копірайтер викреслює двадцяту назву');
		this.phase('naming', 'Копірайтер шукає назви, колеги читають його ідеї', { strategist: 'table', designer: 'table' });
		const naming = async () => {
			this.agent('copywriter', 'thinking', 'шукає назви');
			const g = gpt ? await this.maybeGpt('copywriter', 'naming') : undefined;
			return this.ask('copywriter', 'core', 'naming', prompt.naming(this.pos, ideas, g, tried), SCHEMA.naming, () => fake.naming(ideas.map((x) => x.idea), !!g), normNaming, { fix: 'Пар менше трьох. Дай рівно 3 в options: перша — до ідеї 1, друга — до ідеї 2, третя — до ідеї 3. У кожної є і назва, і слоган.' });
		};
		const [nm, strategist, designer] = await Promise.all([naming(), this.review('strategist', ideas), this.review('designer', ideas)]);
		this.say('copywriter', nm.thought, 'thought', undefined, nm.options.map((o) => `${o.name} — «${o.slogan}» (${o.why})`));
		if (nm.gptTake) this.note(`Копірайтер про Джіпітенка: ${nm.gptTake}`);
		return nm.options.map((o, i) => {
			const remarks = { ...(strategist ? { strategist: strategist[i] } : {}), ...(designer ? { designer: designer[i] } : {}) };
			return { idea: ideas[i].idea, how: ideas[i].how, name: o.name, slogan: o.slogan, why: o.why, ...(strategist || designer ? { remarks } : {}) };
		});
	}

	/** Репліки колеги про три ідеї. Не вийшло — картки покажемо без них: рецензія ніколи не тримає гру. */
	private async review(role: 'strategist' | 'designer', ideas: Idea[]): Promise<string[] | null> {
		try {
			await this.gate();
			this.agent(role, 'thinking', 'читає ідеї копірайтера');
			const remarks = await this.once({
				label: `review:${role}`, soft: true, purpose: 'review', who: `review:${role}`, model: this.deps.models.review, system: this.sys(role),
				user: prompt.review(role, this.teamBrief ?? this.state.brief, this.pos, ideas), schema: SCHEMA.review, fake: () => fake.review(role, ideas.map((x) => x.idea)), take: normReview
			});
			this.agent(role, 'idle', 'чекає твого вибору');
			if (remarks) this.note(`${ROLE_NAME[role]} про ідеї`, remarks);
			else log('warn', 'review_skipped', { run: this.id, role });
			return remarks;
		} catch (e) {
			if (isAbortError(e)) throw e;
			log('warn', 'review_skipped', { run: this.id, role, ...errFields(e) });
			this.agent(role, 'idle', 'чекає твого вибору');
			return null;
		}
	}

	/** Клієнт прийняв платформу: чи це досі та ідея, яку команда принесла, і яка його репліка вдарила найсильніше. */
	private async judge() {
		const first = this.state.first;
		if (!first || this.state.brief.custom) return;
		const now = cardOf(this.state.elements);
		if (untouched(first, now)) {
			this.state.ideaState = 'alive';
			return;
		}
		const rounds = this.state.verdicts.filter((v) => v.stage === 'core' && v.verdict === 'rework');
		// Убити ідею могла лише взята правка, і то з кола, після якого ідея, назва чи слоган справді змінились.
		const hits = rounds.filter((v) => v.hit?.some((x) => x === 'idea' || x === 'name' || x === 'slogan'));
		const candidates = [...new Set((hits.length ? hits : rounds).flatMap((v) => (v.picked ?? []).map((i) => v.demands[i])))];
		let killer = guessKiller(rounds);
		try {
			const r = await this.once({
				label: 'judge', soft: true, purpose: 'gpt', who: 'judge', model: this.deps.models.gpt, system: JUDGE_CARD, user: prompt.judge(first, now, candidates), schema: SCHEMA.judge,
				fake: () => fake.judge(rounds.filter((v) => v.hit?.includes('idea')).length, candidates.indexOf(killer ?? '')),
				take: (j) => normJudge(j, candidates)
			});
			// Ідея слово в слово та сама — «нічого не лишилось» про неї не скажеш, хай як змінились назва і слоган.
			this.state.ideaState = r.state === 'dead' && first.idea === now.idea ? 'crippled' : r.state;
			killer = r.killer ?? killer;
		} catch (e) {
			if (isAbortError(e)) throw e;
			log('warn', 'judge_fallback', { run: this.id, ...errFields(e) });
			this.state.ideaState = guessState(first, now);
		}
		if (this.state.ideaState !== 'alive' && killer) this.state.killer = killer;
		this.emit();
	}

	private drawLogos(text: string, reroll = 0) {
		const idea = this.state.elements.idea?.text;
		return this.ask('designer', 'core', 'logos', text, SCHEMA.logos, () => fake.logos(idea, reroll), normLogos, { fix: 'Знаки вийшли порожніми: фігури без розміру або злились із тлом. Перемалюй 3 знаки: від 2 до 6 видимих фігур, розміри не менше 6, кольори a і b контрастні до bg.' });
	}

	/** Знак під правки. null — правки не про знак, він лишився як був. */
	private redrawLogo(text: string, notes: string[], strong: boolean) {
		return this.ask('designer', 'rework', 'logo', text, relogoSchema(), () => fake.relogo(notes, this.state.elements.logo),
			(j) => ({ thought: String(j.thought ?? ''), logo: j.changed === false ? null : normLogo(j) }),
			{ strong, fix: 'Знак вийшов порожнім: фігури без розміру або злились із тлом. Перемалюй: від 2 до 6 видимих фігур, радіуси й розміри не менше 6, кольори a і b контрастні до bg.' });
	}

	private setEl(id: ElementId, text: string, details: string[], extra: Partial<ElementValue> = {}) {
		const prev = this.state.elements[id];
		this.state.elements = {
			...this.state.elements,
			[id]: { id, text, details, reworks: prev?.reworks ?? 0, ...(prev?.rejected ? { rejected: prev.rejected } : {}), ...(prev?.logo ? { logo: prev.logo } : {}), ...(prev?.image ? { image: prev.image } : {}), ...(prev?.why ? { why: prev.why } : {}), ...extra }
		};
		this.emit();
	}

	private bump(id: ElementId) {
		const e = this.state.elements[id];
		if (e) this.setEl(id, e.text, e.details, { reworks: e.reworks + 1 });
		if (!this.state.changed.includes(id)) this.state.changed = [...this.state.changed, id];
	}

	/**
	 * Етап «гравець → клієнт». Платформа: два кола правок клієнта, на третьому він у захваті.
	 * Комунікація: одне коло «а додайте QR і АКЦІЮ», на другому — «беру». Гравець може кинути проєкт.
	 */
	private async stage(stage: 'core' | 'content', approved = false): Promise<boolean> {
		const ids: ElementId[] = stage === 'core' ? CORE : CONTENT;
		const playerPhase: RunPhase = stage === 'core' ? 'player_core' : 'player_content';
		const decisionPhase: RunPhase = stage === 'core' ? 'client_decision_core' : 'client_decision_content';
		const you: StepKey = stage === 'core' ? 'you_core' : 'you_content';
		const them: StepKey = stage === 'core' ? 'client_core' : 'client_content';
		// Взяв замало правок або без кринжової — клієнт ображається і додає коло (раз на етап).
		let rounds = stage === 'core' ? MAX_CLIENT_ROUNDS : COMMS_ROUNDS;
		let extended = false;
		/** Правки, яких не взяли, а клієнт лишився незадоволений: наступного кола повторить їх зліше. */
		let returned: Returned[] = [];
		let kept = false;
		let advised = false;
		const { name, gender } = this.state.brief.client;
		const { second } = this;

		this.state.editAvailable = true;
		// Платформу керівник уже погодив по частинах (позиціонування, назва, знак) — зведення перед клієнтом не потрібне.
		for (; !approved; ) {
			this.idle();
			this.phase(playerPhase, this.state.editAvailable ? 'Твій хід: реклама готова, глянь до клієнта' : 'Правки внесли. Несемо клієнту?', { strategist: 'table', copywriter: 'table', designer: 'table' });
			for (const r of ROLES) this.agent(r, 'idle', 'чекає твого рішення');
			const d = await this.wait([playerPhase]);
			if (d.action !== 'edit') break;
			this.state.editAvailable = false;
			this.record(you, d.notes.map((n) => `Твоя правка: ${n}`));
			this.note('Твої правки', d.notes);
			await this.rework(stage, 'керівник агенції', d.notes, concerns(d.notes.map((text) => ({ text }))));
		}
		this.state.editAvailable = false;
		this.record(you, ['Показав клієнту']);

		this.state.clientInOffice = true;
		for (let round = 1; round <= (this.state.brief.custom ? SELF_ROUNDS + 1 : rounds); round++) {
			this.state.clientRound = round;
			if (this.state.brief.custom) {
				// Гравець сам дивиться роботу й вирішує: «беру» або правки текстом (лисий проговорює їх у баблі).
				this.idle();
				const cp: RunPhase = stage === 'core' ? 'client_core' : 'client_content';
				this.phase(cp, round > SELF_ROUNDS ? 'Ти — клієнт: правок більше не буде, лише «беру»' : 'Ти — клієнт: бери або повертай з правками', { strategist: 'table', copywriter: 'table', designer: 'table' });
				for (const r of ROLES) this.agent(r, 'idle', 'нервово чекає');
				const d = await this.wait([cp]);
				if (d.action !== 'feedback') {
					const v: ClientVerdict = { stage, round, reaction: 'Беру.', lines: [stage === 'core' ? 'Беру. Логотип я б зробив більшим, але беру.' : 'Беру. Рахунок скиньте в телеграм.'], demands: [], verdict: 'ok', mood: 90 };
					this.state.verdicts = [...this.state.verdicts, v];
					this.say('client', v.lines[0], 'client');
					this.record(them, [`Коло ${round}: беру`]);
					this.cheer(stage === 'core' ? 6 : 8);
					this.state.clientInOffice = false;
					return true;
				}
				const v: ClientVerdict = { stage, round, reaction: '', lines: d.notes, demands: d.notes, verdict: 'rework', mood: 50 };
				this.state.verdicts = [...this.state.verdicts, v];
				for (const n of d.notes) this.say('client', n, 'client');
				this.record(them, d.notes.map((n) => `Коло ${round}, твоя правка: ${n}`));
				this.cheer(-3);
				// кинув правки — і пішов: команда переробляє без нього
				this.state.clientInOffice = false;
				// Свій бриф: гравець — розумний замовник, тож команда виконує суть правки, а не вписує її дослівно.
				const before = cardOf(this.state.elements);
				await this.rework(stage, 'керівник агенції', d.notes, concerns(d.notes.map((text) => ({ text }))));
				if (stage === 'core') this.stamp(round, d.notes.map((text) => ({ text })), before);
				for (const r of ROLES) this.tire(r, 3);
				this.idle();
				this.phase(playerPhase, 'Переробили під твої правки. Тепер подивись очима клієнта', { strategist: 'table', copywriter: 'table', designer: 'table' });
				await this.wait([playerPhase]);
				this.state.clientInOffice = true;
				continue;
			}
			this.work(stage === 'core' ? 'platform' : 'comms', 1);
			this.step(round > 1 ? `${name} шукає, що б ще поміняти` : `${name} гортає презентацію з телефона`);
			this.phase(stage === 'core' ? 'client_core' : 'client_content', `${name} дивиться роботу${round > 1 ? ` (коло ${round})` : ''}`, { strategist: 'table', copywriter: 'table', designer: 'table' });
			for (const r of ROLES) this.agent(r, 'idle', 'нервово чекає');
			await this.pass();
			const items = ids.map((id) => this.state.elements[id]).filter((e): e is ElementValue => !!e);
			const last = round >= rounds;
			const mix = last ? undefined : fitMix(this.mix(stage, round), returned.length);
			// Клієнт глянув на людей: від цього, а не від роботи, залежить, скільки він поступиться.
			const seen = last ? null : await this.look(stage);
			const count = mix ? mixSize(mix) + returned.length : 0;
			const scary = mix ? mix.serious + returned.filter((x) => x.kind === 'fear').length : 0;
			const terms: PickRule = { vibe: seen?.vibe, ...(second ? { by: [0, 1], clash: [0, 1] } : {}) };
			const promised = seen && mix ? needFor(count, scary, terms) : 0;
			const vibe = seen ? { vibe: seen.vibe, need: promised, n: count, pair: !!second, hint: needsHint(count, scary, terms) } : undefined;
			const again = returned.map((x) => x.text);
			const asked = [...new Set(this.state.verdicts.flatMap((v) => v.demands))].filter((x) => !again.includes(x) && !this.forgiven.includes(x));
			const did = last ? [...new Set(this.state.verdicts.filter((v) => v.stage === stage).flatMap((v) => (v.picked ?? []).map((i) => v.demands[i])))] : undefined;
			// Телевізор просить один раз: далі його або взяли, або він сам вернеться серед непочутого.
			const budget = stage === 'content' && round === 1 ? this.state.brief.budget : undefined;
			const back = returned;
			returned = [];
			const c: ClientTurn = await this.once({
				label: `client:${stage}`, purpose: 'client', who: 'client', model: this.deps.models.client, system: clientCard(this.state.brief.client, this.state.brief.text),
				user: prompt.client({
					items, stage, round, last, gender, mix, budget, vibe, asked, done: did, returned: back, forgiven: this.forgiven, kept, second,
					extra: stage === 'content' ? `Бренд-платформу (${this.state.elements.name?.text}, «${this.state.elements.slogan?.text}») ти вже затвердив.` : undefined,
					hints: last ? [] : this.hints(stage, round), adviser: this.adviser(round)
				}),
				schema: last ? SCHEMA.clientLast : second ? pairSchema() : SCHEMA.client,
				fake: () => fake.client({
					stage, round, last, gender, name: this.state.elements.name?.text ?? '', idea: this.state.elements.idea?.text ?? '', slogan: this.state.elements.slogan?.text ?? '', banner: this.state.elements.instagram?.details[0],
					seed: `${this.id}:${stage}:${round}`, mix: mix ?? { empty: 0, dumb: 0, serious: 0 }, asked: [...asked, ...this.forgiven], back, budget, vibe, pair: !!second, other: second?.gender
				}),
				take: (j) => normClient(j, stage, last, { back, gender, other: second?.gender, pair: !!second, classic: stage === 'content' && round === 1 ? `${this.id}:classic` : undefined })
			});
			this.tick();
			this.idle();
			const n = c.demands.length;
			const rule: PickRule = { vibe: seen?.vibe, by: c.by, clash: c.clash };
			const need = seen ? needFor(n, c.cringe.length, rule) : 0;
			const line = seen ? this.vibeLine(seen.vibe, need, n, need === promised ? c.vibeLine : '', `${stage}:${round}`, !!c.clash, needsHint(n, c.cringe.length, rule)) : '';
			const lines = spoken(c, line, second);
			const v: ClientVerdict = {
				stage, round, rounds, ...(extended ? { extra: true } : {}), reaction: c.reaction, lines, demands: c.demands, cringe: c.cringe, kinds: c.kinds, verdict: c.verdict, mood: c.mood,
				...(seen ? { vibe: seen.vibe, energy: seen.energy, need, needCringe: needsCringe(seen.vibe, c.cringe.length), vibeLine: line } : {}),
				...(c.by && c.clash ? { by: c.by, clash: c.clash } : {})
			};
			for (const x of lines) this.say('client', x, 'client');
			this.state.verdicts = [...this.state.verdicts, v];
			this.record(them, [`Коло ${round}: ${lines.join(' / ')}`, `Підсумок: ${c.reaction}`, ...c.demands.map((x, i) => `Вимога${second && c.by ? ` (${c.by[i] ? second.name : name})` : ''}: ${x}`)]);
			this.note(c.verdict === 'ok' ? `${name} у захваті` : `${name} хоче правок`, [c.reaction, ...c.demands], true);
			// Статус і люди не видають вирок наперед: спершу клієнт договорить, потім відкриється вікно.
			this.phase(decisionPhase, `${name} каже, що думає`);
			for (const r of ROLES) this.agent(r, 'idle', 'слухає клієнта');
			const d = await this.wait([decisionPhase]);
			// Мораль міняється вже після вікна: смужки в офісі не мають видати вирок, поки клієнт ще говорить.
			this.cheer(c.verdict !== 'ok' ? -5 : stage === 'core' ? 6 : 8);
			if (c.verdict === 'ok') {
				this.state.clientInOffice = false;
				return true;
			}
			if (d.action === 'giveup') {
				this.note('Ти кинув проєкт.');
				this.record(them, ['Ти кинув проєкт']);
				this.cheer(-6);
				this.state.clientInOffice = false;
				return false;
			}
			// Гравець відмітив, які правки беремо. Клієнта почули — решту він відпускає назавжди; ні — вона повернеться.
			const chosen = d.action === 'retry' && d.picks ? d.picks : c.demands.map((_, i) => i).filter((i) => i !== c.clash?.[1]);
			const pm = pickMood(c.mood, n, chosen, c.cringe, rule);
			// Зайве коло буває раз на етап. Не почули й удруге — він дописує обовʼязкове сам: ігнорувати його не вигідніше, ніж торгуватись.
			const pushed = !pm.ok && extended;
			const picks = pushed ? completePicks(n, chosen, c.cringe, rule) : [...chosen];
			const forced = picks.filter((i) => !chosen.includes(i));
			const TAG: Record<string, string> = { air: '(смакова дрібниця) ', question: '(питання про сенс) ', fear: '(страх) ' };
			const skipped = c.demands.flatMap((text, i): Returned[] => (picks.includes(i) ? [] : [{ text, kind: c.kinds[i], ...(c.by ? { by: c.by[i] } : {}) }]));
			const patch = (p: Partial<ClientVerdict>) => (this.state.verdicts = this.state.verdicts.map((x) => (x.stage === stage && x.round === round ? { ...x, ...p } : x)));
			patch({ picked: [...picks], mood: pm.mood, satisfied: pm.ok, ...(forced.length ? { forced } : {}) });
			this.record(them, [
				...(chosen.length ? [`Беремо в роботу: ${chosen.map((i) => c.demands[i]).join('; ')}`] : ['Лишили як є']),
				...(forced.length ? [`${name} ${gender === 'f' ? 'дописала сама' : 'дописав сам'}: ${forced.map((i) => c.demands[i]).join('; ')}`] : []),
				...(skipped.length ? [`${pm.ok || extended ? 'Можна не робити' : 'Не взяли'}: ${skipped.map((x) => x.text).join('; ')}`] : [])
			]);
			const bye = `${this.id}:part:${stage}:${round}`;
			if (pushed) this.say('client', pushedLine(gender, bye), 'client');
			else if (skipped.length) this.say('client', partingLine(pm.ok, gender, bye, !picks.length), 'client');
			if (pm.ok || pushed) this.forgiven.push(...skipped.map((x) => x.text));
			else {
				extended = true;
				rounds++;
				// З пари, що суперечить, вертається лише його половина: обох разом однаково не виконати, а порізно вони вже не пара.
				const rival = c.by && c.clash?.every((i) => !picks.includes(i)) ? c.demands[c.clash.find((i) => c.by![i] === 1)!] : undefined;
				returned = skipped.filter((x) => x.text !== rival);
				if (rival) this.forgiven.push(rival);
				this.note(`${name} відчуває, що ${gender === 'f' ? 'її' : 'його'} не почули: буде ще одне коло`);
				this.cheer(-3);
			}
			// Бадьорій команді дозволили нічого не міняти: переробляти нема чого, він одразу дивиться далі.
			kept = !picks.length;
			if (kept) {
				this.note('Лишили як є.');
				continue;
			}
			// Рівень 2: гравець уже вибрав, але біля клієнта є хтось, хто теж розбирається. Раз на етап.
			if (this.state.brief.tier === 2 && !this.state.brief.custom && !advised) {
				advised = true;
				const v = await this.advise(stage, items, c, picks, seen?.vibe === 'fresh');
				patch({ demands: [...c.demands], kinds: [...c.kinds], picked: [...picks], adviser: v });
				this.record(them, [`${v.who.charAt(0).toUpperCase()}${v.who.slice(1)}: ${v.line}`]);
			}
			const taken = picks.map((i) => c.demands[i]);
			const tagged = picks.map((i) => `${TAG[c.kinds[i]] ?? ''}${c.demands[i]}`);
			// клієнт іде, поки команда переробляє, і повертається на наступне коло
			this.state.clientInOffice = false;
			const before = cardOf(this.state.elements);
			await this.rework(stage, 'клієнт', stage === 'core' ? tagged : taken, concerns(picks.map((i) => ({ text: c.demands[i], kind: c.kinds[i] }))));
			patch({ hit: [...this.state.changed] });
			if (stage === 'core') this.stamp(round, picks.map((i) => ({ text: c.demands[i], kind: c.kinds[i] })), before);
			for (const r of ROLES) this.tire(r, 3);
			// Після переробки — знову зведення: гравець бачить, яким став проєкт, і несе клієнту.
			this.idle();
			this.phase(playerPhase, `Переробили під правки клієнта. Глянь, що вийшло, і неси назад`, { strategist: 'table', copywriter: 'table', designer: 'table' });
			for (const r of ROLES) this.agent(r, 'idle', 'чекає твого рішення');
			await this.wait([playerPhase]);
			this.state.clientInOffice = true;
		}
		this.state.clientInOffice = false;
		return false;
	}

	/**
	 * Порадник міняє вже вибране: дописує свою правку в c.demands і picks або переписує одну з узятих.
	 * Настрій клієнта пораховано до нього, тож зайвого кола через нього не буває. Не вдалось спитати — порада з набору.
	 * looks — команда бадьора, і він чіпляється лише до знака: інакше вберегти ідею не вийшло б за жодного вибору.
	 */
	private async advise(stage: 'core' | 'content', items: ElementValue[], c: ClientTurn, picks: number[], fresh: boolean): Promise<NonNullable<ClientVerdict['adviser']>> {
		const { brief } = this.state;
		const who = brief.adviser ?? someAdviser(this.id);
		const looks = fresh && stage === 'core';
		const taken = picks.map((i) => c.demands[i]);
		const seed = `${this.id}:advice:${stage}`;
		this.phase(stage === 'core' ? 'client_core' : 'client_content', `${who.charAt(0).toUpperCase()}${who.slice(1)} теж має думку`);
		let tip: Tip;
		try {
			tip = await this.once({
				label: `adviser:${stage}`, soft: true, quick: true, purpose: 'client', who: 'adviser', model: this.deps.models.gpt, system: ADVISER_CARD,
				user: prompt.adviser({ who, client: brief.client, stage, items, taken, looks }), schema: SCHEMA.adviser,
				fake: () => fake.adviser({ stage, who, taken, looks, seed }), take: (j) => normAdviser(j, taken, looks)
			});
		} catch (e) {
			if (isAbortError(e)) throw e;
			log('warn', 'adviser_fallback', { run: this.id, ...errFields(e) });
			tip = advice({ stage, who, looks, seed });
		}
		let index = picks[tip.index];
		if (tip.mode === 'change') c.demands[index] = tip.text;
		else {
			index = c.demands.push(tip.text) - 1;
			c.kinds.push(looks ? 'air' : 'fear');
			picks.push(index);
		}
		this.say('client', tip.line, 'client');
		return { who, line: tip.line, index, mode: tip.mode };
	}

	/** Від чого клієнт відмовився сам: більше не просить. */
	private forgiven: string[] = [];
	private vibeLines: string[] = [];

	/** Знімок команди очима клієнта. */
	private async look(stage: 'core' | 'content') {
		const key = this.key(`snap:${stage}`);
		// Після перезапуску — те, що він тоді побачив: від цього залежить, скільки правок уже пообіцяв.
		const old = await this.recorded('snap', key);
		if (old) return { vibe: old.vibe, energy: old.energy };
		const each = (f: (r: Role) => number): Burnout => ({ strategist: f('strategist'), copywriter: f('copywriter'), designer: f('designer') });
		const morale = each((r) => this.moraleOf(r)), burnout = each((r) => this.burnoutOf(r));
		const seen = { vibe: vibeOf(morale, burnout), energy: energyOf(morale, burnout) };
		this.write({ k: 'snap', key, ...seen });
		return seen;
	}

	/** Його слова про команду: власні, а як промовчав чи збився з числом — з набору, без повторів за бриф. */
	private vibeLine(vibe: NonNullable<ClientVerdict['vibe']>, need: number, n: number, own: string, key: string, pair: boolean, hint: boolean): string {
		const seed = `${this.id}:vibe:${key}`;
		const fits = own && numbersFit(own, need, n, pair) && !said(own, this.vibeLines);
		let line = fits ? own : vibeLine(vibe, need, n, this.state.brief.client.gender, seed, pair, this.vibeLines);
		this.vibeLines.push(line);
		if (!namesCount(line, need, n, pair)) line = `${line} ${countTail(need, n, pair)}`;
		// Узяв рівно стільки, скільки сказано, а він незадоволений — так не можна: умову про серйозну він каже сам.
		if (hint && !hinted(line)) line = `${line} ${hintLine(`${seed}:hint`)}`;
		return line;
	}

	/** Картка команди до й після правок: на неї лягає репліка клієнта. */
	private stamp(round: number, taken: { text: string; kind?: string }[], before: CoreCard) {
		const after = cardOf(this.state.elements);
		const line = culprit(before, after, taken);
		const short = line.length <= 80 ? line : `${line.slice(0, 79).replace(/\s+\S*$/u, '')}…`;
		const full = (['idea', 'name', 'slogan'] as const).some((x) => this.state.changed.includes(x));
		this.state.stamp = { round, line: short, before, after, full };
	}

	/** Узгоджена переробка: позиціонування → назва й слоган → знак (або канали). crew — кого правки стосуються. */
	private async rework(stage: 'core' | 'content', who: 'керівник агенції' | 'клієнт', notes: string[], crew: Set<Role> = new Set(ROLES)) {
		this.state.changed = [];
		this.phase(stage === 'core' ? 'rework_core' : 'rework_content', who === 'клієнт' ? 'Переробляємо під клієнта' : 'Команда враховує твої правки', { strategist: 'desk', copywriter: 'desk', designer: 'desk' });
		if (stage === 'core') {
			this.work('platform', crew.size);
			for (const r of ROLES) if (!crew.has(r)) this.agent(r, 'idle', r === 'strategist' ? 'не її правка' : 'не його правка');
			// Нову суть має підхопити копірайтер, а нову назву — дизайнер, навіть якщо сама правка не про них.
			const pull = (r: Role) => {
				if (crew.has(r)) return;
				crew.add(r);
				if (this.state.task) this.state.task = { ...this.state.task, total: this.state.task.total + 1 };
			};
			// Керівник бачить картку «Стратегія» і може правити сам розбір; правки клієнта розбір не чіпають.
			const lead = who !== 'клієнт' && this.read ? this.read : undefined;
			let shifted = false;
			if (crew.has('strategist')) {
				shifted = await this.repos(who, notes, lead);
				if (shifted) pull('copywriter');
			}
			if (crew.has('copywriter')) {
				const was = this.state.elements.name?.text;
				await this.rewrite(who, notes, shifted, !!lead);
				if (this.state.elements.name?.text !== was) pull('designer');
			}
			if (crew.has('designer')) await this.relogo(who, notes, !!lead);
		} else {
			this.work('comms', CONTENT.length + 1);
			this.step(who === 'клієнт' ? 'Вносять правки клієнта. Ідея поки дихає' : 'Враховують твої правки');
			// Правка керівника про банер не має переписувати Threads і ролик: канал, якого правки не стосуються, лишається як був.
			const lead = who !== 'клієнт';
			const redone: ContentElement[] = [];
			await Promise.all(CONTENT.map(async (id) => {
				const r = ELEMENT_OWNER[id];
				const cur = this.state.elements[id];
				if (!cur) return;
				await this.gate();
				this.agent(r, 'thinking', DOING[id][2]);
				const { raw, out } = await this.ask(r, 'rework', `recontent:${id}`, prompt.recontent(id, who, notes, cur), lead ? reworkSchema(id) : SCHEMA[id], () => fake.content(id, { name: this.state.elements.name?.text, idea: this.state.elements.idea?.text, notes, cur, lead }), (j) => ({ raw: j, out: normContent(id, j) }), { strong: lead });
				// Повернув слово в слово — канал не переробляли, і картинку до нього теж не перемальовуємо.
				const same = (!out.text || out.text === cur.text) && (!out.details.length || out.details.join('\n') === cur.details.join('\n'));
				if (same || (lead && raw.changed === false)) {
					this.say(r, out.thought);
					this.agent(r, 'done', 'лишив як було');
					this.tick();
					return;
				}
				this.setEl(id, out.text || cur.text, out.details.length ? out.details : cur.details);
				this.bump(id);
				redone.push(id);
				this.say(r, out.thought);
				this.agent(r, 'done', 'правки внесено');
				this.tick();
			}));
			const pics = redone.filter((id): id is 'instagram' | 'youtube' => id === 'instagram' || id === 'youtube');
			if (pics.length) {
				this.step(pics.length > 1 ? 'Дизайнер перемальовує банер і розкадровку' : pics[0] === 'instagram' ? 'Дизайнер перемальовує банер' : 'Дизайнер перемальовує розкадровку');
				await this.images(pics);
			}
			this.tick();
		}
	}

	/** Стратегиня переглядає позиціонування. true — суть змінилась. */
	private async repos(who: 'керівник агенції' | 'клієнт', notes: string[], lead?: Read): Promise<boolean> {
		this.step(who === 'клієнт' ? 'Стратегиня рятує суть від правок' : 'Стратегиня звіряє суть з твоїми правками');
		await this.pass();
		this.agent('strategist', 'thinking', 'переглядає позиціонування');
		const rp = await this.ask('strategist', 'rework', 'reposition', prompt.reposition(who, notes, this.pos, lead), lead ? SCHEMA.repositionLead : SCHEMA.reposition,
			() => fake.reposition(notes, this.pos, who === 'клієнт'), (j) => normReposition(j, this.pos, lead), { strong: !!lead });
		if (rp.changed) {
			this.pos = rp.pos;
			this.setEl('positioning', rp.pos.positioning, [`Роль: ${rp.pos.role}`, `Ворог: ${rp.pos.enemy}`], rp.why ? { why: rp.why } : {});
			this.bump('positioning');
		}
		if (rp.read) {
			this.read = rp.read;
			this.state.strategy = { problem: rp.read.problem, insight: rp.read.insight, advantage: rp.read.advantage, direction: rp.read.direction };
			this.record('strategy', ['Після твоїх правок:', ...readText(rp.read).split('\n')]);
		}
		const changed = rp.changed || !!rp.read;
		this.say('strategist', rp.thought, 'thought', undefined, [changed ? `Змінила: ${rp.why}` : 'Позиціонування лишила']);
		this.agent('strategist', 'done', changed ? 'оновила стратегію' : 'лишила позиціонування');
		this.tick();
		return changed;
	}

	/** Копірайтер переглядає ідею, назву й слоган. */
	private async rewrite(who: 'керівник агенції' | 'клієнт', notes: string[], shifted: boolean, strong: boolean) {
		this.step(who === 'клієнт' ? 'Копірайтер перекладає правку з клієнтської на людську' : 'Копірайтер підкручує слоган');
		await this.pass();
		const name = this.state.elements.name?.text ?? '', slogan = this.state.elements.slogan?.text ?? '';
		this.agent('copywriter', 'thinking', 'переглядає назву й слоган');
		const curIdea = this.state.elements.idea?.text ?? '';
		const curHow = this.state.elements.idea?.details[0] ?? '';
		const rn = await this.ask('copywriter', 'rework', 'rename', prompt.rename(who, notes, this.pos, shifted, name, slogan, curIdea, curHow, this.banned), SCHEMA.rename,
			() => fake.rename(notes, { idea: curIdea, how: curHow, name, slogan }, who === 'клієнт', this.state.brief.client.gender, this.banned), (j) => normRename(j, name, slogan), { strong });
		// Погоджену назву міняє лише правка про назву; відкинуті гравцем не повертаються.
		if (rn.name !== name && !nameAllowed(rn.name, name, notes, this.banned, who === 'клієнт')) {
			log('info', 'name_kept', { run: this.id });
			const keep = (x: string) => x.replaceAll(rn.name, name);
			Object.assign(rn, { idea: keep(rn.idea), how: keep(rn.how), slogan: keep(rn.slogan), name });
		}
		if (rn.changed) {
			// Ідея і рядок «як живе» міняються разом: інакше прибране гравцем лишається в деталях («тарілки вже чисті»).
			const idea = rn.idea || curIdea;
			const how = rn.how || (idea === curIdea ? curHow : '');
			if (idea && (idea !== curIdea || how !== curHow)) { this.setEl('idea', idea, how ? [how] : [], rn.why ? { why: rn.why } : {}); this.bump('idea'); }
			if (rn.name !== name) { this.banned.push(name); this.setEl('name', rn.name, [], rn.why ? { why: rn.why } : {}); this.bump('name'); }
			if (rn.slogan !== slogan) { this.setEl('slogan', rn.slogan, []); this.bump('slogan'); }
		}
		this.say('copywriter', rn.thought, 'thought', undefined, [rn.changed ? `${rn.name} — «${rn.slogan}»: ${rn.why}` : 'Назву й слоган лишив']);
		this.agent('copywriter', 'done', rn.changed ? 'переписав' : 'лишив як було');
		this.tick();
	}

	private async relogo(who: 'керівник агенції' | 'клієнт', notes: string[], strong: boolean) {
		this.step(who === 'клієнт' ? 'Дизайнер відкриває файл «знак_фінал_фінал_2»' : 'Дизайнер підправляє знак');
		await this.pass();
		this.agent('designer', 'thinking', 'переглядає знак');
		const { thought, logo: lg } = await this.redrawLogo(prompt.relogo(who, notes, this.pos, this.state.elements.name?.text ?? ''), notes, strong);
		if (lg) {
			this.setEl('logo', lg.concept, [], { logo: lg.logo, why: lg.thought });
			this.record('logo', [`Після правок (${who}): ${lg.concept}`], lg.logo);
			this.bump('logo');
		}
		this.say('designer', thought.slice(0, 120), 'thought', undefined, [lg ? lg.concept : 'Знак лишив']);
		this.agent('designer', 'done', lg ? 'оновив знак' : 'знак лишив');
		this.tick();
	}

	/** Бриф для підказок команди: у своєму брифі клієнт у грі — «Ти», а команді він — «Замовник». */
	private teamBrief: Brief | null = null;

	private pack(): string {
		const e = this.state.elements;
		const budget = this.state.brief.budget;
		return [`${briefBlock(this.teamBrief ?? this.state.brief)}\n\nЗатверджена платформа:`, `- Позиціонування: ${this.pos.positioning}`, `- Роль бренду: ${this.pos.role}; ворог: ${this.pos.enemy}`, `- Креативна ідея: ${e.idea?.text ?? '—'}${e.idea?.details[0] ? ` Як живе: ${e.idea.details[0]}` : ''}`, ...(budget ? [`- Рекламний бюджет: ${budget.toLocaleString('uk-UA')} ₴ — шукаємо дешеві віральні ходи, телевізор і білборди його зʼїдять`] : []), `- Назва: ${e.name?.text ?? '—'}`, `- Слоган: ${e.slogan?.text ?? '—'}`, `- Знак: ${e.logo?.text ?? '—'}`].join('\n');
	}

	private async contentStep(id: ContentElement) {
		const r = ELEMENT_OWNER[id];
		await this.gate();
		this.agent(r, 'thinking', DOING[id][0]);
		// Свіжий контекст: без історії правок «виконуй дослівно», лише бриф і затверджена платформа.
		const out = await this.once({ label: `content:${id}`, purpose: 'content', who: r, model: this.creative, system: this.sys(r), user: prompt.content(id, this.pack()), schema: SCHEMA[id], fake: () => fake.content(id, { name: this.state.elements.name?.text, idea: this.state.elements.idea?.text }), take: (j) => normContent(id, j) });
		this.tire(r, 3);
		this.setEl(id, out.text, out.details);
		this.say(r, out.thought, 'thought', undefined, [out.text, ...out.details]);
		this.record('content', [`${ELEMENT_TITLE[id]}: ${[out.text, ...out.details].join(' · ')}`]);
		this.agent(r, 'done', DOING[id][1]);
	}

	/** Банер Instagram і обкладинка YouTube у піксельному стилі гри (Gemini). Без ключа — заглушки; збій картинки бриф не валить. */
	private async images(only?: ('instagram' | 'youtube')[]) {
		await this.pass();
		this.phase('images', only?.length === 1 ? (only[0] === 'instagram' ? 'Дизайнер перемальовує банер' : 'Дизайнер перемальовує розкадровку ролика') : 'Дизайнер малює банер і розкадровку ролика', { designer: 'desk' });
		this.agent('designer', 'thinking', only?.length === 1 ? (only[0] === 'instagram' ? 'малює банер' : 'малює розкадровку') : 'малює банер і розкадровку');
		const e = this.state.elements;
		const logoPng = e.logo?.logo ? rasterLogo(e.logo.logo, 256) : null;
		const refs = logoPng ? [{ mime: 'image/png', data: logoPng }] : [];
		// Стиль описуємо словами, без назв ігор: з назвою Gemini малював персонажів тієї гри.
		const STYLE = 'Cozy 16-bit pixel art: chunky visible pixels, warm saturated palette, dark coloured outlines (not black), soft dithering, no photorealism, no 3D-render gradients. All people are original characters invented for this ad, ordinary Ukrainians; do not depict or imitate characters from any existing video game, cartoon or film.';
		const mark = logoPng ? 'Place the provided pixel logo (first image) as the brand mark, keep its shapes and colours exactly.' : '';
		const colours = `Use the brand colours ${e.logo?.logo?.palette.a ?? ''} and ${e.logo?.logo?.palette.b ?? ''}. All text must be crisp pixel text, spelled exactly, nothing else written.`;
		// Чим менше тексту просимо намалювати, тим менше Gemini його калічить: на обкладинці — лише назва ролика.
		const extras = (e.instagram?.details ?? []).slice(1).join('; ');
		const jobs: { id: 'instagram' | 'youtube'; prompt: string; aspect: '1:1' | '16:9' }[] = [
			{
				id: 'instagram', aspect: '1:1',
				prompt: `${STYLE}\nA square Instagram ad banner for the brand «${e.name?.text ?? ''}».\nText on the banner, spelled exactly in Ukrainian, nothing else written: the headline «${e.instagram?.text ?? ''}» in big pixel letters${extras ? `, plus these client-requested elements drawn as they are: ${extras}` : ''}.\nScene: ${e.instagram?.details[0] ?? ''}.\nAny phone screen, sign, paper or label in the scene shows simple shapes or blank lines, never small text or made-up words.\n${mark} Put it in a corner.\n${colours}`
			},
			{
				id: 'youtube', aspect: '16:9',
				prompt: `${STYLE}\nA simple storyboard sheet for a short funny ad video: a 2×2 grid of four pixel-art frames with thin dark borders on a light paper background.\nThe ONLY text allowed: one big digit in the top-left corner of each frame — 1, 2, 3, 4. No words, no captions, no titles anywhere.\nFrames (describe only the picture; any sign, screen, poster or paper in a frame stays blank, without letters; never write frame titles or labels):\n${(e.youtube?.details ?? []).slice(0, 4).map((x, i) => `${i + 1}. ${sceneOnly(x)}`).join('\n')}\n${mark ? 'In frame 4 show the provided logo small.' : ''}\nUse the brand colours ${e.logo?.logo?.palette.a ?? ''} and ${e.logo?.logo?.palette.b ?? ''}.`
			}
		];
		await Promise.all(jobs.filter((j) => !only || only.includes(j.id)).map(async (j) => {
			const key = this.key(`image:${j.id}`);
			const old = await this.recorded('image', key);
			const pic = old ?? (await this.draw(key, j, refs));
			const dir = join(this.deps.dataDir, 'images', this.id);
			this.state.imagesUsd += pic.usd;
			this.trace.push({ t: pic.t, purpose: 'image', who: j.id, model: this.deps.images.demo ? 'demo' : 'gemini', prompt: j.prompt, response: pic.file ?? pic.error ?? '', stop: null, ms: pic.ms, usd: pic.usd });
			const cur = this.state.elements[j.id];
			// Записаний файл міг зникнути з диска: тоді показуємо канал без картинки, а не платимо за неї ще раз.
			if (pic.file && cur && (!old || existsSync(join(dir, pic.file)))) this.setEl(j.id, cur.text, cur.details, { image: `/api/images/${this.id}/${pic.file}` });
			if (pic.error) this.note(`Картинка «${ELEMENT_TITLE[j.id]}» не вийшла: ${pic.error}`);
		}));
		this.agent('designer', 'done', 'картинки готові');
	}

	/** Одна картинка: файл на диску й рядок у журналі. Збій — теж результат: бриф іде далі без неї. */
	private async draw(key: string, j: { id: string; prompt: string; aspect: '1:1' | '16:9' }, refs: { mime: string; data: Buffer }[]): Promise<ImageEntry> {
		await this.budget(key);
		const started = Date.now();
		const e: ImageEntry = { k: 'image', key, t: new Date().toISOString(), prompt: j.prompt, ms: 0, usd: 0 };
		try {
			const img = await this.deps.images.generate(j.prompt, refs, { aspect: j.aspect, who: `${this.id}:${j.id}`, signal: this.abort.signal });
			e.usd = img.usd;
			const dir = join(this.deps.dataDir, 'images', this.id);
			mkdirSync(dir, { recursive: true });
			const file = `${j.id}-${Date.now().toString(36)}.${img.mime.includes('png') ? 'png' : 'jpg'}`;
			writeFileSync(join(dir, file), img.data);
			e.file = file;
		} catch (err) {
			e.usd ||= Number((err as { usd?: number }).usd) || 0;
			if (isAbortError(err) || this.abort.signal.aborted) {
				if (e.usd) this.deps.onSpend?.('gemini', e.usd);
				else if (!this.deps.images.demo) this.deps.onUnseen?.(UNSEEN_USD.image);
				throw err;
			}
			e.error = String((err as Error).message).slice(0, 120);
			log('warn', 'image_failed', { run: this.id, id: j.id, msg: e.error });
		}
		e.ms = Date.now() - started;
		if (e.usd) this.deps.onSpend?.('gemini', e.usd);
		this.alive();
		this.failed.delete(key);
		this.write(e);
		return e;
	}

	/** Зупинити все, що чекає чи в дорозі. */
	private stop() {
		this.abort.abort();
		this.waiter = null;
		delete this.state.asking;
		this.live();
		this.wake();
		for (const r of this.halted.splice(0)) r();
	}

	/** Гравець кинув бриф. Якщо той стояв через збій або саме повторює крок, що не вдався, — це не його провина, і бриф повертається у вхідні. */
	drop() {
		if (this.state.result) return;
		const technical = this.state.phase === 'stuck' || this.failed.size > 0;
		this.stop();
		this.finish('dropped', technical);
	}

	/* ─────────── фінал ─────────── */

	/** technical — зірвалось не через гравця: ні грошей, ні репутації, ні втоми; день лишається той самий. */
	private finish(verdict: 'ok' | 'reject' | 'dropped', technical = false) {
		if (this.queue) this.live();
		delete this.state.stuck;
		delete this.state.event;
		const elements = Object.values(this.state.elements).filter((e): e is ElementValue => !!e);
		const { performanceHits } = qualityOf(elements);
		const fee = this.state.brief.fee;
		const prepay = this.state.brief.prepay;
		const pay: RunResult['pay'] = technical ? [] : [
			{ label: 'Передплата 20% (прийшла на старті)', amount: prepay },
			{ label: this.contentAccepted ? 'Клієнт прийняв усе: решта 80%' : 'Решта 80%: проєкт кинуто', amount: this.contentAccepted ? fee - prepay : 0 }
		];
		const paid = pay.reduce((n, p) => n + p.amount, 0);
		if (verdict === 'reject') for (const r of ROLES) this.tire(r, 8);
		if (verdict === 'dropped' && !technical) this.cheer(-6);
		const { ideaState, killer, first, brief: { custom } } = this.state;
		// Гроші клієнт платить за будь-якої ідеї; репутація — за те, чи вона вціліла.
		const repDelta = technical ? 0 : verdict === 'dropped' ? REP_DROPPED : verdict === 'reject' ? REP_GIVEUP : custom ? REP_OWN : REP_BY_IDEA[ideaState ?? 'alive'];
		const result: RunResult = {
			verdict, paid, pay, repDelta,
			...(technical ? { technical } : {}),
			...(ideaState ? { ideaState } : {}), ...(killer ? { killer } : {}), ...(first ? { first } : {}),
			notes: performanceHits && !custom ? ['У фінальній версії лишились знижки й «акція». У портфоліо таке не кладуть.'] : [],
			// Робота не пішла в залік, а кава з піцою — так: за них керівник уже заплатив.
			burnoutDelta: { ...(technical ? this.given.stress : this.burnoutDelta) },
			moraleDelta: { ...(technical ? this.given.morale : this.moraleDelta) }
		};
		this.state.result = result;
		this.state.clientInOffice = false;
		this.state.paused = false;
		this.record('done', pay.map((p) => `${p.label}: ${p.amount.toLocaleString('uk-UA')} ₴`));
		for (const r of ROLES) {
			this.state.agents[r].status = this.burnoutOf(r) >= 85 ? 'tired' : 'idle';
			this.state.agents[r].spot = 'coffee';
			this.state.agents[r].doing = verdict === 'ok' ? 'святкує з кавою' : 'пʼє каву мовчки';
		}
		const word = verdict === 'ok' ? 'Клієнт заплатив усе' : 'Проєкт кинуто';
		this.phase('done', technical ? 'Бриф повернувся у вхідні' : `${word}: +${paid.toLocaleString('uk-UA')} ₴, репутація ${repDelta >= 0 ? '+' : ''}${repDelta}`);
		log('info', 'run_done', { run: this.id, verdict, technical, paid, repDelta, idea: ideaState, calls: this.state.calls, usd: Number(this.state.costUsd.toFixed(4)), images_usd: this.state.imagesUsd });
		this.deps.onFinish?.(this);
	}
}

export { ROLE_NAME };
